# Accessibility

The dashboard uses native HTML forms, labels, buttons, inputs, headings, and a select filter. Status and count text are exposed as live regions; entity states announce updates. Keyboard users can reach controls in document order, use search/domain/attention filters, and see a visible focus outline. Reset returns focus to search. Toggle buttons and capability sliders have entity-specific accessible names.

Controls are disabled while an entity is unknown, unavailable, disconnected, or already pending. State text distinguishes `unknown` from `unavailable`; “unavailable” describes Home Assistant's reported state and does not diagnose physical connectivity.

Known limitations: this small page has not had a formal WCAG audit or broad screen-reader/browser testing. Rapid entity updates may generate live-region announcements. The red/white/black palette and individual control states should be evaluated with the user's browser, assistive technology, and display settings.
