package neo

import (
	"slices"
	"strings"

	"github.com/a-h/templ"
)

// otpDefaultMask is DEFAULT_MASK of web/lib/neo-otp/neo-otp.ts.
const otpDefaultMask = "######"

// otpPreview returns the [data-neo-otp-preview] values of the mask in effect,
// with attrs over mask as [OTPAttrs] renders them: "" for a box, else the
// separator. A mask without slots falls back to the default, as in <neo-otp>.
func otpPreview(mask Attr[string], attrs templ.Attributes) []string {
	m := mask.Or("")
	if v, ok := attrs["mask"]; ok {
		m, _ = v.(string)
	}
	items := parseOTPMask(m)
	if !slices.Contains(items, "") {
		items = parseOTPMask(otpDefaultMask)
	}
	return items
}

// parseOTPMask mirrors parseMask in web/lib/mask.ts. Keep the 2 in sync.
func parseOTPMask(mask string) []string {
	var items []string
	escaped := false
	for _, c := range mask {
		switch {
		case escaped:
			items = append(items, string(c))
			escaped = false
		case c == '\\':
			escaped = true
		case strings.ContainsRune("#UlAaX*", c):
			items = append(items, "")
		default:
			items = append(items, string(c))
		}
	}
	if escaped {
		items = append(items, `\`)
	}
	return items
}
