// mirrorValidity copies the validity of a field in the host's shadow root to
// the host. The form only validates the host.
export function mirrorValidity(internals: ElementInternals, field: HTMLInputElement | HTMLTextAreaElement): void {
	// A disabled or read-only field has no message, and setValidity throws without one.
	if (!field.willValidate || field.validity.valid) internals.setValidity({});
	else internals.setValidity(field.validity, field.validationMessage, field);
}
