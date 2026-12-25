package runtime

import (
	"testing"
)

func TestCompileAndPrepare(t *testing.T) {
	scope := Scope{"http://127.0.0.1:8765", "/notes"}
	events := []Event{
		{"edit", Target{"textbox", "Title"}},
		{"click", Target{"button", "Save"}},
	}
	w, err := Compile("Save draft", scope, events, Outcome{Target: Target{"status", "Draft"}, Input: "input1"})
	if err != nil {
		t.Fatal(err)
	}
	if w.Steps[0].Input != "input1" || w.Steps[1].Action != Click {
		t.Fatalf("wrong plan: %+v", w.Steps)
	}
	digest, err := Approve(w)
	if err != nil {
		t.Fatal(err)
	}
	caps := []string{Fill, Click, Assert}
	p, err := Prepare(w, digest, scope, caps, map[string]string{"input1": "Tomorrow"})
	if err != nil || p.Expected != "Tomorrow" || p.Steps[0].Value != "Tomorrow" {
		t.Fatalf("prepare: %+v %v", p, err)
	}
	for _, tc := range []struct {
		name   string
		digest string
		scope  Scope
		caps   []string
		inputs map[string]string
	}{
		{"changed revision", "changed", scope, caps, map[string]string{"input1": "ok"}},
		{"changed page", digest, Scope{scope.Origin, "/other"}, caps, map[string]string{"input1": "ok"}},
		{"capability absent", digest, scope, []string{Fill, Assert}, map[string]string{"input1": "ok"}},
		{"unbound input", digest, scope, caps, nil},
		{"extra input", digest, scope, caps, map[string]string{"input1": "ok", "other": "extra"}},
	} {
		t.Run(tc.name, func(t *testing.T) {
			if _, err := Prepare(w, tc.digest, tc.scope, tc.caps, tc.inputs); err == nil {
				t.Fatal("expected preparation to fail")
			}
		})
	}
}

func TestRejectsScopesAndUnsupportedActions(t *testing.T) {
	for _, origin := range []string{"https://", "https://a@b.test", "https://example.com?x", "http://127.0.0.1.evil.test", "http://localhost@evil.test", "http://localhost?", "http://localhost/x"} {
		if err := ValidateScope(Scope{origin, "/"}); err == nil {
			t.Errorf("accepted %s", origin)
		}
	}
	if _, err := Compile("unknown", Scope{"http://localhost", "/"}, []Event{{"shell", Target{"button", "Run"}}}, Outcome{Target: Target{"status", "Result"}, Text: "Done"}); err == nil {
		t.Fatal("compiled an unsupported action")
	}
}

func TestExecutionTransitions(t *testing.T) {
	p := Plan{Steps: []Operation{{Action: Click}}, Verify: Target{"status", "Result"}, Expected: "Done"}
	for _, tc := range []struct {
		name    string
		results []string
		want    string
		index   int
	}{
		{"fresh result", []string{"mismatch", "ok", "mismatch", "match"}, "verified", 1},
		{"stale result", []string{"match"}, "failed", 0},
		{"ambiguous", []string{"mismatch", "ambiguous"}, "failed", 0},
		{"cancel", []string{"mismatch", "ok", "cancelled"}, "cancelled", 1},
		{"timeout", []string{"mismatch", "ok", "timeout"}, "failed", 1},
	} {
		t.Run(tc.name, func(t *testing.T) {
			state := Start()
			for _, result := range tc.results {
				if _, err := Next(p, state); err != nil {
					t.Fatal(err)
				}
				state = Advance(p, state, result)
			}
			if state.Status != tc.want || state.Index != tc.index {
				t.Fatalf("state: %+v", state)
			}
		})
	}
}

// scriptedAdapter exercises the runtime boundary without a browser or clock.
type scriptedAdapter struct {
	results []string
	actions []Operation
}

func (a *scriptedAdapter) execute(operation Operation) string {
	a.actions = append(a.actions, operation)
	if len(a.results) == 0 {
		return "unsupported"
	}
	result := a.results[0]
	a.results = a.results[1:]
	return result
}

func TestAdapterRefusalStopsBeforeLaterEffects(t *testing.T) {
	plan := Plan{
		Steps: []Operation{
			{Action: Click, Target: Target{"button", "Choose report"}},
			{Action: Click, Target: Target{"button", "Generate preview"}},
		},
		Verify:   Target{"status", "Result"},
		Expected: "Done",
	}
	adapter := scriptedAdapter{results: []string{"mismatch", "ambiguous"}}
	state := Start()
	for {
		operation, err := Next(plan, state)
		if err != nil {
			break
		}
		state = Advance(plan, state, adapter.execute(operation))
	}
	if state.Status != "failed" || state.Code != "ambiguous" || state.Index != 0 {
		t.Fatalf("incorrect failure: %+v", state)
	}
	if len(adapter.actions) != 2 || adapter.actions[0].Action != Assert ||
		adapter.actions[1].Target.Name != "Choose report" {
		t.Fatalf("incorrect dispatched operations: %+v", adapter.actions)
	}
}

func TestDownloadOutcomeBindsPathAndVerification(t *testing.T) {
	scope := Scope{"http://127.0.0.1:8765", "/"}
	target := Target{"link", "Download weekly report"}
	outcome := Outcome{Target: target, DownloadPath: "/reports/weekly.csv"}
	workflow, err := Compile("Download report", scope, nil, outcome)
	if err != nil {
		t.Fatal(err)
	}
	digest, err := Approve(workflow)
	if err != nil {
		t.Fatal(err)
	}
	plan, err := Prepare(workflow, digest, scope, []string{Download, VerifyDownload}, nil)
	if err != nil {
		t.Fatal(err)
	}
	if len(plan.Steps) != 1 || plan.Steps[0].Action != Download || plan.Steps[0].Value != outcome.DownloadPath ||
		plan.Verification == nil || plan.Verification.Action != VerifyDownload {
		t.Fatalf("unexpected download plan: %+v", plan)
	}
	if _, err := Prepare(workflow, digest, scope, []string{Download, Assert}, nil); err == nil {
		t.Fatal("missing download verifier accepted")
	}
	workflow.Outcome.DownloadPath = "/reports/other.csv"
	if _, err := Prepare(workflow, digest, scope, []string{Download, VerifyDownload}, nil); err == nil {
		t.Fatal("changed report accepted against the original approval")
	}
	workflow.Steps = append(workflow.Steps, Step{Action: Download, Target: target})
	if workflow.Validate() == nil {
		t.Fatal("more than one download accepted")
	}
	for _, resource := range []string{"//example.test/report.csv", "/../report.csv", "/report.csv?token=abc", "/report.html", "report.csv"} {
		outcome.DownloadPath = resource
		if _, err := Compile("Download report", scope, nil, outcome); err == nil {
			t.Errorf("accepted unsupported resource %q", resource)
		}
	}
}

func TestDownloadHandoffRequiresExplicitApprovalAndCapability(t *testing.T) {
	scope := Scope{"http://127.0.0.1:8765", "/"}
	outcome := Outcome{
		Target: Target{"link", "Download report"}, DownloadPath: "/report.csv", RevealDownload: true,
	}
	workflow, err := Compile("Download and reveal", scope, nil, outcome)
	if err != nil {
		t.Fatal(err)
	}
	digest, err := Approve(workflow)
	if err != nil {
		t.Fatal(err)
	}
	caps := []string{Download, VerifyDownload, RevealDownload}
	if _, err := Prepare(workflow, digest, scope, caps[:2], nil); err == nil {
		t.Fatal("handoff was accepted without a reveal capability")
	}
	plan, err := Prepare(workflow, digest, scope, caps, nil)
	if err != nil || plan.PostVerification == nil || plan.PostVerification.Action != RevealDownload {
		t.Fatalf("approved handoff missing: %+v, %v", plan, err)
	}
	workflow.Outcome.RevealDownload = false
	if _, err := Prepare(workflow, digest, scope, caps, nil); err == nil {
		t.Fatal("handoff choice was changed after approval")
	}
	outcome = Outcome{Target: Target{"status", "Report"}, Text: "Ready", RevealDownload: true}
	if _, err := Compile("Reveal a DOM result", scope, []Event{{"click", Target{"button", "Run"}}}, outcome); err == nil {
		t.Fatal("handoff without a download was accepted")
	}
}

func TestHTTPSBindings(t *testing.T) {
	scope := Scope{"https://reports.example.test", "/report"}
	if err := ValidateScope(scope); err != nil {
		t.Fatal(err)
	}
	if _, err := Compile("download", scope, nil, Outcome{Target: Target{"link", "Export"}, DownloadPath: "/report.csv"}); err == nil {
		t.Fatal("download allowed on HTTPS")
	}
}
