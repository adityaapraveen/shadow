package runtime

import "errors"

type State struct {
	Status string `json:"status"`
	Index  int    `json:"index"`
	Code   string `json:"code,omitempty"`
}

func Start() State {
	return State{Status: "checking"}
}

func Next(plan Plan, state State) (Operation, error) {
	switch state.Status {
	case "checking", "verifying":
		if plan.Verification != nil {
			return *plan.Verification, nil
		}
		return Operation{Action: Assert, Target: plan.Verify, Value: plan.Expected}, nil
	case "running":
		if state.Index >= 0 && state.Index < len(plan.Steps) {
			return plan.Steps[state.Index], nil
		}
	}
	return Operation{}, errors.New("No operation is available in this execution state.")
}

func Advance(plan Plan, state State, result string) State {
	if _, err := Next(plan, state); err != nil {
		return state
	}
	if result == "cancelled" || result == "interrupted" {
		state.Status, state.Code = result, result
		return state
	}
	switch state.Status {
	case "checking":
		switch result {
		case "mismatch", "absent":
			state.Status = "running"
			return state
		case "match":
			result = "already_satisfied"
		}
	case "running":
		if result == "ok" {
			state.Index++
			if state.Index == len(plan.Steps) {
				state.Status = "verifying"
			}
			return state
		}
	case "verifying":
		switch result {
		case "match":
			state.Status = "verified"
			return state
		case "mismatch", "absent":
			return state
		}
	}
	state.Status, state.Code = "failed", result
	return state
}
