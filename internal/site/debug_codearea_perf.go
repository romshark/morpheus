package site

import (
	"math/rand/v2"
	"strings"
)

// codeareaPerfCount is the number of editors /debug-codearea-perf/ renders.
const codeareaPerfCount = 1000

type codeareaPerfMessage struct {
	Value    string
	Marks    []codeareaPerfMark
	Readonly bool
}

type codeareaPerfMark struct {
	Start, End int
	Text       string
}

var codeareaPerfWords = strings.Fields(`lorem ipsum dolor sit amet consectetur
	adipiscing elit sed do eiusmod tempor incididunt ut labore et dolore magna
	aliqua enim ad minim veniam quis nostrud exercitation ullamco laboris nisi`)

var codeareaPerfArgs = []string{
	"{name}", "{user}", "{place}", "{count, number}", "{amount, number, currency}",
	"{ratio, number, percent}", "{date, date, long}", "{date, date, short}",
	"{time, time, short}",
}

// codeareaPerfMessages returns n ICU messages in 6 shapes: text with up to 2
// arguments, an inline plural, a multi-line plural, a multi-line select, a
// select of nested plurals and a long line that wraps. 1 in 10 is read-only.
// 1 in 20 marks its 1st argument name as an error. The messages are ASCII,
// which makes byte offsets the UTF-16 offsets marks take. The fixed seed
// renders the same page on every build.
func codeareaPerfMessages(n int) []codeareaPerfMessage {
	r := rand.New(rand.NewPCG(3, 4))
	words := func(lo, hi int) string {
		ws := make([]string, lo+r.IntN(hi-lo+1))
		for k := range ws {
			ws[k] = codeareaPerfWords[r.IntN(len(codeareaPerfWords))]
		}
		return strings.Join(ws, " ")
	}
	text := func(lo, hi int) string {
		s := words(lo, hi)
		for range r.IntN(3) {
			s += " " + codeareaPerfArgs[r.IntN(len(codeareaPerfArgs))] + " " + words(1, hi)
		}
		return s
	}
	plural := func(indent string) string {
		return "{count, plural,\n" +
			indent + "  =0 {" + text(1, 4) + "}\n" +
			indent + "  one {# " + text(1, 4) + "}\n" +
			indent + "  other {# " + text(1, 4) + "}\n" +
			indent + "}"
	}
	msgs := make([]codeareaPerfMessage, n)
	for i := range msgs {
		var v string
		switch r.IntN(6) {
		case 0:
			v = text(3, 8) + "."
		case 1:
			v = words(1, 4) + " {count, plural, one {# " + words(1, 3) + "} other {# " + words(1, 3) + "}}."
		case 2:
			v = plural("")
		case 3:
			v = "{gender, select,\n  female {" + text(2, 5) + "}\n  male {" + text(2, 5) +
				"}\n  other {" + text(2, 5) + "}\n}"
		case 4:
			v = "{gender, select,\n  female {" + plural("  ") + "}\n  other {" + plural("  ") + "}\n}"
		default:
			v = text(40, 80) + "."
		}
		m := codeareaPerfMessage{Value: v, Readonly: r.IntN(10) == 0}
		if r.IntN(20) == 0 {
			if start := strings.IndexByte(v, '{') + 1; start > 0 {
				end := start + strings.IndexAny(v[start:], ",}")
				m.Marks = []codeareaPerfMark{{start, end, "Unknown argument " + v[start:end]}}
			}
		}
		msgs[i] = m
	}
	return msgs
}
