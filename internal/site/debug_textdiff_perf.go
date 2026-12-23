package site

import (
	"math/rand/v2"
	"slices"
	"strings"
)

// textdiffPerfCount is the number of diffs /debug-neo-textdiff-perf renders.
const textdiffPerfCount = 1000

type textdiffPair struct{ Before, After string }

var textdiffPerfWords = strings.Fields(`lorem ipsum dolor sit amet consectetur
	adipiscing elit sed do eiusmod tempor incididunt ut labore et dolore magna
	aliqua enim ad minim veniam quis nostrud exercitation ullamco laboris nisi
	aliquip ex ea commodo consequat duis aute irure in reprehenderit voluptate
	velit esse cillum fugiat nulla pariatur excepteur sint occaecat cupidatat non
	proident sunt culpa qui officia deserunt mollit anim id est laborum`)

// textdiffPerfPairs returns n pairs of 5 to 80 words, a line break after every
// 12th. The after text has 1 to 4 word edits, and 1 in 5 also a doubled space.
// Each word keeps the space or line break after it through the edits, which
// keeps the lines from re-wrapping. 1 in 20 pairs is equal. The fixed seed
// renders the same page on every build. The page's script generates other
// sizes with the same rules.
func textdiffPerfPairs(n int) []textdiffPair {
	r := rand.New(rand.NewPCG(1, 2))
	word := func() string { return textdiffPerfWords[r.IntN(len(textdiffPerfWords))] }
	sep := func(w string) string { return w[len(strings.TrimRight(w, " \n")):] }
	text := func(words []string) string { return strings.TrimRight(strings.Join(words, ""), " \n") }
	pairs := make([]textdiffPair, n)
	for i := range pairs {
		words := make([]string, 5+r.IntN(76))
		for k := range words {
			words[k] = word() + " "
			if (k+1)%12 == 0 {
				words[k] = strings.TrimSpace(words[k]) + "\n"
			}
		}
		p := textdiffPair{Before: text(words)}
		if r.IntN(20) == 0 {
			p.After = p.Before
			pairs[i] = p
			continue
		}
		edited := slices.Clone(words)
		for range 1 + r.IntN(4) {
			k := r.IntN(len(edited))
			switch r.IntN(4) {
			case 0:
				edited[k] = word() + sep(edited[k])
			case 1:
				edited = slices.Insert(edited, k, word()+" ")
			case 2:
				if len(edited) > 1 {
					edited = slices.Delete(edited, k, k+1)
				}
			default:
				edited[k] = strings.ToUpper(edited[k][:1]) + edited[k][1:]
			}
		}
		p.After = text(edited)
		if r.IntN(5) == 0 {
			if k := strings.IndexByte(p.After, ' '); k >= 0 {
				p.After = p.After[:k] + " " + p.After[k:]
			}
		}
		pairs[i] = p
	}
	return pairs
}
