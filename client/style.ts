export const panelStyle = `
[data-dot-panel] {
  --dw-fg:var(--dsw-alias-label-primary,CanvasText);
  --dw-muted:var(--dsw-alias-label-secondary,color-mix(in srgb,CanvasText 68%,Canvas));
  --dw-stroke:var(--dsw-alias-border-l3,color-mix(in srgb,currentColor 15%,transparent));
  --dw-hover:var(--dsw-alias-interactive-bg-hover,color-mix(in srgb,currentColor 6%,transparent));
  --dw-bg:var(--dsw-alias-bg-layer-1,Canvas);
  --dw-chip:var(--dsw-alias-bg-module-platform,color-mix(in srgb,currentColor 5%,transparent));
  --dw-brand:var(--dsw-alias-state-business-primary,#4169db);
  --dw-green:var(--dsw-alias-state-success-primary,#13845c);
  --dw-red:var(--dsw-alias-state-error-primary,#d14339);
  --dw-warn:var(--dsw-alias-state-warn-label,#ad6807);
  color:var(--dw-fg);font:inherit;font-size:13px;line-height:1.55;
  width:100%;max-width:760px;min-width:0;box-sizing:border-box;overflow-wrap:anywhere;
  container:dot-work / inline-size;text-align:left;
}
[data-dot-panel] *,[data-dot-panel] *:before {box-sizing:border-box;min-width:0}
[data-dot-panel] :is(section,article,aside,header,nav,fieldset,p,h3,h4,figure,ul,li){margin:0;padding:0;border:0}
[data-dot-panel] :is(button,input,select) {font:inherit;color:inherit;line-height:1.4}
[data-dot-panel] button,[data-dot-panel] a {cursor:pointer;-webkit-tap-highlight-color:transparent}
[data-dot-panel] :is(button,input,select,a,summary):focus-visible{outline:2px solid var(--dsw-focus-ring-color,var(--dw-brand));outline-offset:2px}
[data-dot-panel] :is(button,input,select):disabled {opacity:.53;cursor:not-allowed}
[data-dot-panel] a {color:var(--dw-brand);text-decoration:none;display:inline-flex;align-items:center;gap:2px}
[data-dot-panel] a:hover {text-decoration:underline}
[data-dot-panel] h3 {font-size:15px;font-weight:600;line-height:1.45}
[data-dot-panel] h4 {font-size:13px;font-weight:600}
[data-dot-panel] .dw-column {display:flex;flex-direction:column;gap:12px}
[data-dot-panel] .dw-flow {display:flex;align-items:center;flex-wrap:wrap;gap:7px}
[data-dot-panel] .dw-between {justify-content:space-between}
[data-dot-panel] .dw-tail {justify-content:flex-end}
[data-dot-panel] .dw-fill {flex:1}
[data-dot-panel] .dw-fine {color:var(--dw-muted);font-size:12px;line-height:1.6}
[data-dot-panel] .dw-code {font-family:var(--ds-font-family-code,ui-monospace,monospace);font-size:12px;overflow-wrap:anywhere}
[data-dot-panel] .dw-rule {border-top:1px solid var(--dw-stroke);padding-top:12px}
[data-dot-panel] .dw-button {
  display:inline-flex;align-items:center;justify-content:center;gap:5px;min-height:30px;
  border:1px solid var(--dw-stroke);border-radius:var(--dsw-radius-md,8px);
  padding:5px 11px;background:transparent;font-weight:500;transition:background-color .14s;
}
[data-dot-panel] .dw-button:hover:enabled {background:var(--dw-hover)}
[data-dot-panel] .dw-button.flat {border-color:transparent;color:var(--dw-muted);padding-inline:7px}
[data-dot-panel] .dw-button.primary {background:var(--dw-brand);border-color:transparent;color:white}
[data-dot-panel] .dw-button.primary:hover:enabled {background:color-mix(in srgb,var(--dw-brand) 92%,black)}
[data-dot-panel] .dw-button.danger {border-color:transparent;color:var(--dw-red)}
[data-dot-panel] .dw-button.danger:hover:enabled {background:color-mix(in srgb,var(--dw-red) 8%,transparent)}
[data-dot-panel] .dw-svg {display:block;flex:none}
[data-dot-panel] .dw-tabs {display:flex;align-items:stretch;gap:18px;border-bottom:1px solid var(--dw-stroke);flex-wrap:wrap}
[data-dot-panel] .dw-tabs button {border:0;background:none;padding:3px 1px 8px;color:var(--dw-muted);position:relative}
[data-dot-panel] .dw-tabs [aria-pressed=true] {color:var(--dw-fg);font-weight:600}
[data-dot-panel] .dw-tabs [aria-pressed=true]:before {content:"";position:absolute;bottom:-1px;left:0;right:0;height:2px;background:currentColor;border-radius:2px}
[data-dot-panel] .dw-card {
  border:1px solid var(--dsw-alias-settings-card-stroke,var(--dw-stroke));
  background:var(--dsw-alias-settings-card-fill,transparent);border-radius:var(--dsw-radius-xl,13px);padding:14px;
}
[data-dot-panel] .dw-column.tight {gap:5px}
[data-dot-panel] .dw-pill {display:inline-flex;align-items:center;gap:5px;width:fit-content;padding:2px 7px;border-radius:99px;color:var(--dw-muted);background:var(--dw-hover);font-size:12px;white-space:nowrap}
[data-dot-panel] .dw-pill:before {content:"";width:6px;height:6px;flex:none;border-radius:50%;background:currentColor}
[data-dot-panel] .dw-pill.good,[data-dot-panel] .dw-good {color:var(--dw-green)}
[data-dot-panel] .dw-pill.busy,[data-dot-panel] .dw-info {color:var(--dw-brand)}
[data-dot-panel] .dw-pill.bad,[data-dot-panel] .dw-bad {color:var(--dw-red)}
[data-dot-panel] .dw-pill.attention,[data-dot-panel] .dw-attention {color:var(--dw-warn)}
[data-dot-panel] .dw-message {font-size:12px;color:var(--dw-brand);padding:9px 11px;background:color-mix(in srgb,currentColor 6%,transparent);border-radius:8px}
[data-dot-panel] .dw-message[role=alert] {color:var(--dw-red)}
[data-dot-panel] .dw-empty {padding:20px 16px;text-align:center;display:flex;align-items:center;flex-direction:column;gap:9px}
[data-dot-panel] .dw-empty p {max-width:360px}
[data-dot-panel] .dw-feature {border-radius:13px;background:color-mix(in srgb,var(--dw-brand) 9%,transparent);color:var(--dw-brand);width:42px;height:42px;display:grid;place-items:center}
[data-dot-panel] label {margin:0}
[data-dot-panel] .dw-field {display:flex;flex-direction:column;gap:5px}
[data-dot-panel] .dw-label {font-weight:500}
[data-dot-panel] .dw-field input:not([type=checkbox],[type=radio]),[data-dot-panel] select {
  display:block;max-width:100%;width:100%;padding:7px 10px;background:var(--dw-bg);font-weight:400;
  border:1px solid var(--dsw-alias-border-l4,var(--dw-stroke));border-radius:var(--dsw-radius-md,8px);
}
[data-dot-panel] select {appearance:auto;width:auto;cursor:pointer;font-size:12px;padding:5px 7px}
[data-dot-panel] .dw-check {display:flex;align-items:flex-start;gap:7px;line-height:20px;cursor:pointer}
[data-dot-panel] .dw-check input {appearance:auto;accent-color:var(--dw-brand);flex:none;margin:3px 0 0;width:14px;height:14px;cursor:inherit}
[data-dot-panel] .dw-choices {display:flex;gap:7px 17px;flex-wrap:wrap}
[data-dot-panel] .dw-list {max-height:218px;overflow:auto;overscroll-behavior:contain;border:1px solid var(--dw-stroke);border-radius:9px}
[data-dot-panel] .dw-row {display:flex;flex-wrap:wrap;align-items:center;gap:6px 12px;padding:9px 0}
[data-dot-panel] .dw-list .dw-row {padding-inline:10px}
[data-dot-panel] .dw-row+.dw-row {border-top:1px solid var(--dw-stroke)}
[data-dot-panel] .dw-check.dw-fill,[data-dot-panel] .dw-row>.dw-fill {flex-basis:144px}
[data-dot-panel] .dw-row:hover {background:var(--dw-hover)}
[data-dot-panel] details>summary {cursor:pointer;font-weight:500;font-size:13px;list-style:inside disclosure-closed}
[data-dot-panel] details[open]>summary {list-style:inside disclosure-open;margin-bottom:10px}
[data-dot-panel] .dw-panel {display:flex;flex-direction:column;gap:14px;padding:4px 2px}
[data-dot-panel] .dw-steps {counter-reset:dwsteps}
[data-dot-panel] .dw-step {display:flex;align-items:flex-start;gap:10px}
[data-dot-panel] .dw-step:before {counter-increment:dwsteps;content:counter(dwsteps);background:var(--dw-chip);border-radius:50%;display:grid;place-items:center;height:24px;width:24px;flex:none;font-weight:600}
@container dot-work (max-width:400px) {
  [data-dot-panel] .dw-tabs {gap:12px}
  [data-dot-panel] .dw-card {padding:11px}
  [data-dot-panel] .dw-button {padding-inline:8px}
  [data-dot-panel] .dw-row .dw-check.dw-fill {flex-basis:100%}
  [data-dot-panel] .dw-row select {width:100%}
  [data-dot-panel] .dw-flow.dw-tail {justify-content:flex-start}
}
@media(prefers-reduced-motion:reduce){[data-dot-panel] .dw-button{transition:none}}
`
