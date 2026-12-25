package runtime

import (
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"net/url"
	"path"
	"regexp"
	"slices"
	"strings"
	"unicode"
)

const (
	Click          = "ui.click"
	Fill           = "ui.fill"
	Assert         = "ui.assert"
	Download       = "browser.download"
	VerifyDownload = "browser.verify_download"
	RevealDownload = "filesystem.reveal_download"
	MaxSteps       = 40
)

type Scope struct {
	Origin string `json:"origin"`
	Path   string `json:"path"`
}

type Target struct {
	Role string `json:"role"`
	Name string `json:"name"`
}

type Event struct {
	Kind   string `json:"kind"`
	Target Target `json:"target"`
}

type Outcome struct {
	Target         Target `json:"target"`
	Text           string `json:"text,omitempty"`
	Input          string `json:"input,omitempty"`
	DownloadPath   string `json:"downloadPath,omitempty"`
	RevealDownload bool   `json:"revealDownload,omitempty"`
}

type Step struct {
	Action string `json:"action"`
	Target Target `json:"target"`
	Input  string `json:"input,omitempty"`
}

type Workflow struct {
	Version int     `json:"version"`
	Name    string  `json:"name"`
	Scope   Scope   `json:"scope"`
	Steps   []Step  `json:"steps"`
	Outcome Outcome `json:"outcome"`
}

type Operation struct {
	Action string         `json:"action"`
	Target Target         `json:"target"`
	Value  string         `json:"value,omitempty"`
	Files  *FileArguments `json:"files,omitempty"`
}

type Plan struct {
	Scope            Scope       `json:"scope"`
	Steps            []Operation `json:"steps"`
	Verify           Target      `json:"verify"`
	Expected         string      `json:"expected"`
	Verification     *Operation  `json:"verification,omitempty"`
	PostVerification *Operation  `json:"postVerification,omitempty"`
}

func ValidateScope(s Scope) error {
	u, err := url.Parse(s.Origin)
	if err != nil || u.Hostname() == "" || u.User != nil ||
		!(u.Scheme == "https" || (u.Scheme == "http" && (u.Hostname() == "localhost" || u.Hostname() == "127.0.0.1"))) ||
		u.Scheme+"://"+u.Host != s.Origin {
		return errors.New("Use a trusted HTTPS page without a query or fragment, or local HTTP.")
	}
	if !strings.HasPrefix(s.Path, "/") || len(s.Path) > 512 || strings.ContainsAny(s.Path, "?#\\") {
		return errors.New("This page path cannot be used.")
	}
	return nil
}

func validText(value string, max int) bool {
	return value != "" && value == strings.TrimSpace(value) && len(value) <= max &&
		strings.IndexFunc(value, unicode.IsControl) < 0
}

func (t Target) valid(role string) bool {
	return t.Role == role && validText(t.Name, 160)
}

var downloadPathPattern = regexp.MustCompile("^(/[A-Za-z0-9_-][A-Za-z0-9._-]*)+\\.(txt|csv|json)$")

func validDownloadPath(resource string) bool {
	return len(resource) <= 512 && len(path.Base(resource)) <= 120 && downloadPathPattern.MatchString(resource)
}

func Compile(name string, scope Scope, events []Event, outcome Outcome) (Workflow, error) {
	w := Workflow{Version: 1, Name: strings.TrimSpace(name), Scope: scope, Outcome: outcome}
	if len(events) > MaxSteps {
		return Workflow{}, errors.New("Record at most 40 actions.")
	}
	inputs := 0
	for _, event := range events {
		step := Step{Target: event.Target}
		switch event.Kind {
		case "click":
			step.Action = Click
		case "edit":
			inputs++
			step.Action, step.Input = Fill, fmt.Sprintf("input%d", inputs)
		default:
			return Workflow{}, errors.New("Unsupported recorded action.")
		}
		w.Steps = append(w.Steps, step)
	}
	if w.Outcome.DownloadPath != "" {
		w.Steps = append(w.Steps, Step{Action: Download, Target: w.Outcome.Target})
	}
	return w, w.Validate()
}

func (w Workflow) Validate() error {
	if w.Version != 1 || !validText(w.Name, 100) || len(w.Steps) == 0 || len(w.Steps) > MaxSteps {
		return errors.New("Enter a workflow name and demonstrate between 1 and 40 supported actions.")
	}
	if err := ValidateScope(w.Scope); err != nil {
		return err
	}
	inputs := 0
	outcomeBound := false
	downloadOutcome := w.Outcome.DownloadPath != ""
	for index, step := range w.Steps {
		switch step.Action {
		case Click:
			if !step.Target.valid("button") || step.Input != "" {
				return errors.New("Invalid button target.")
			}
		case Fill:
			inputs++
			if !step.Target.valid("textbox") || step.Input != fmt.Sprintf("input%d", inputs) {
				return errors.New("Invalid text field or input binding.")
			}
			outcomeBound = outcomeBound || w.Outcome.Input == step.Input
		case Download:
			if !downloadOutcome || index != len(w.Steps)-1 || step.Target != w.Outcome.Target ||
				!step.Target.valid("link") || step.Input != "" {
				return errors.New("Place the approved download at the end of the workflow.")
			}
		default:
			return errors.New("Unsupported workflow action.")
		}
	}
	if downloadOutcome {
		if !strings.HasPrefix(w.Scope.Origin, "http://") || !validDownloadPath(w.Outcome.DownloadPath) || w.Outcome.Text != "" || w.Outcome.Input != "" ||
			w.Steps[len(w.Steps)-1].Action != Download {
			return errors.New("Choose a named link to an approved local text, CSV or JSON download.")
		}
		return nil
	}
	if w.Outcome.RevealDownload || !w.Outcome.Target.valid("status") ||
		(w.Outcome.Input == "" && !validText(w.Outcome.Text, 512)) ||
		(w.Outcome.Input != "" && (!outcomeBound || w.Outcome.Text != "")) {
		return errors.New("Choose a named outcome and expected text or a valid input prompt.")
	}
	return nil
}

func Approve(w Workflow) (string, error) {
	if err := w.Validate(); err != nil {
		return "", err
	}
	data, err := json.Marshal(w)
	if err != nil {
		return "", err
	}
	hash := sha256.Sum256(data)
	return hex.EncodeToString(hash[:]), nil
}

func Prepare(w Workflow, digest string, scope Scope, caps []string, inputs map[string]string) (Plan, error) {
	hash, err := Approve(w)
	if err != nil {
		return Plan{}, err
	}
	if hash != digest {
		return Plan{}, errors.New("Workflow approval is missing or outdated.")
	}
	if w.Scope != scope {
		return Plan{}, errors.New("Open the approved page before running this workflow.")
	}
	verification := Assert
	plan := Plan{Scope: scope, Verify: w.Outcome.Target, Expected: w.Outcome.Text}
	if w.Outcome.DownloadPath != "" {
		verification = VerifyDownload
		plan.Verification = &Operation{Action: VerifyDownload, Target: w.Outcome.Target}
	}
	if !slices.Contains(caps, verification) {
		return Plan{}, errors.New("The adapter cannot verify this workflow.")
	}
	if w.Outcome.RevealDownload {
		if !slices.Contains(caps, RevealDownload) {
			return Plan{}, errors.New("This adapter cannot show downloaded files in a file manager.")
		}
		plan.PostVerification = &Operation{Action: RevealDownload, Target: w.Outcome.Target}
	}
	bound := 0
	for _, step := range w.Steps {
		if !slices.Contains(caps, step.Action) {
			return Plan{}, errors.New("The adapter cannot perform a required action.")
		}
		op := Operation{Action: step.Action, Target: step.Target}
		if step.Action == Download {
			op.Value = w.Outcome.DownloadPath
		}
		if step.Input != "" {
			value, ok := inputs[step.Input]
			if !ok || !validText(value, 512) {
				return Plan{}, errors.New("Provide a non-empty value without leading or trailing whitespace for every input.")
			}
			op.Value = value
			bound++
		}
		plan.Steps = append(plan.Steps, op)
	}
	if bound != len(inputs) {
		return Plan{}, errors.New("Unexpected workflow inputs.")
	}
	if w.Outcome.Input != "" {
		plan.Expected = strings.Join(strings.Fields(inputs[w.Outcome.Input]), " ")
	}
	return plan, nil
}
