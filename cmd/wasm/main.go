//go:build js && wasm

package main

import (
	"encoding/json"
	"errors"
	"syscall/js"

	"shadow/runtime"
)

type request struct {
	Op           string            `json:"op"`
	Name         string            `json:"name"`
	Scope        runtime.Scope     `json:"scope"`
	Events       []runtime.Event   `json:"events"`
	Outcome      runtime.Outcome   `json:"outcome"`
	Workflow     runtime.Workflow  `json:"workflow"`
	Digest       string            `json:"digest"`
	Capabilities []string          `json:"capabilities"`
	Inputs       map[string]string `json:"inputs"`
	Plan         runtime.Plan      `json:"plan"`
	State        runtime.State     `json:"state"`
	Result       string            `json:"result"`
}

func dispatch(r request) (any, error) {
	switch r.Op {
	case "scope":
		return nil, runtime.ValidateScope(r.Scope)
	case "compile":
		return runtime.Compile(r.Name, r.Scope, r.Events, r.Outcome)
	case "approve":
		return runtime.Approve(r.Workflow)
	case "prepare":
		return runtime.Prepare(r.Workflow, r.Digest, r.Scope, r.Capabilities, r.Inputs)
	case "start":
		return runtime.Start(), nil
	case "next":
		return runtime.Next(r.Plan, r.State)
	case "advance":
		return runtime.Advance(r.Plan, r.State, r.Result), nil
	default:
		return nil, errors.New("Unknown runtime request.")
	}
}

func main() {
	call := js.FuncOf(func(_ js.Value, args []js.Value) any {
		var req request
		var value any
		err := json.Unmarshal([]byte(args[0].String()), &req)
		if err == nil {
			value, err = dispatch(req)
		}
		response := map[string]any{"value": value}
		if err != nil {
			response = map[string]any{"error": err.Error()}
		}
		data, _ := json.Marshal(response)
		return string(data)
	})
	js.Global().Set("shadowRuntime", call)
	select {}
}
