// Package ojson writes JSON objects with a fixed key order and JavaScript-compatible number formatting,
// so the signed snapshot body is byte-identical to what JSON.stringify produced in the original JS signer.
package ojson

import (
	"bytes"
	"encoding/json"
)

// KV is one key/value pair of an ordered object.
type KV struct {
	K string
	V any
}

// Obj is an ordered JSON object.
type Obj []KV

// MarshalJSON writes the pairs in order, without HTML escaping (like JSON.stringify).
func (o Obj) MarshalJSON() ([]byte, error) {
	var b bytes.Buffer
	b.WriteByte('{')
	for i, kv := range o {
		if i > 0 {
			b.WriteByte(',')
		}
		k, err := Marshal(kv.K)
		if err != nil {
			return nil, err
		}
		b.Write(k)
		b.WriteByte(':')
		v, err := Marshal(kv.V)
		if err != nil {
			return nil, err
		}
		b.Write(v)
	}
	b.WriteByte('}')
	return b.Bytes(), nil
}

// Marshal encodes v like JSON.stringify: no HTML escaping, no trailing newline.
// encoding/json already formats float64 the way ECMAScript does (shortest round-trip, exponent
// only below 1e-6 or from 1e21, and "e-7" rather than "e-07").
func Marshal(v any) ([]byte, error) {
	var b bytes.Buffer
	enc := json.NewEncoder(&b)
	enc.SetEscapeHTML(false)
	if err := enc.Encode(v); err != nil {
		return nil, err
	}
	return bytes.TrimRight(b.Bytes(), "\n"), nil
}
