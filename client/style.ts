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
  width:100%;min-width:0;box-sizing:border-box;overflow-wrap:anywhere;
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
[data-dot-panel] .dw-panel {display:flex;flex-direction:column;gap:18px;padding-block:22px 36px}
[data-dot-page] {display:flex;flex-flow:column;min-height:0;flex:1;overflow:auto;padding-top:var(--dsh-frame-top-clearance,0px)}
[data-dot-page] .dw-scroll {flex:1;overflow:auto;min-height:96px;overscroll-behavior:contain}
[data-dot-page] .dw-scroll:focus-visible {outline:2px solid var(--dw-stroke);outline-offset:-2px}
[data-dot-page] :is(.dw-head,.dw-panel) {width:min(100%,1024px);margin:0 auto;padding-inline:clamp(16px,4cqi,40px)}
[data-dot-page] .dw-head {padding-top:clamp(14px,3cqi,32px);display:flex;flex-direction:column;gap:18px}
[data-dot-page] .dw-heading {gap:10px}
[data-dot-page] h2 {color:var(--dw-fg);margin:0;font:inherit;font-weight:650;font-size:21px;letter-spacing:-.02em}
[data-dot-page] .dw-heading .dw-feature {width:34px;height:34px;border-radius:10px}
[data-dot-page] .dw-count {font-size:12px;color:var(--dw-muted);font-variant-numeric:tabular-nums}
[data-dot-page] .dw-tabs {gap:24px;font-size:14px}
[data-dot-page] .dw-tabs button {padding-block:0 11px}
[data-dot-page] .dw-tabs button:hover {color:var(--dw-fg)}
[data-dot-page] .dw-tabs [aria-pressed=true]:before {background:var(--dw-brand)}
[data-dot-page] .dw-connections {display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,370px),1fr));gap:16px}
[data-dot-page] .dw-connections article {gap:16px;padding:18px}
[data-dot-page] .dw-actions {margin-top:auto;padding-top:12px;border-top:1px solid var(--dw-stroke)}
[data-dot-page] .dw-actions .danger {color:var(--dw-muted);padding-inline:5px}
[data-dot-page] .dw-actions .danger:hover {color:var(--dw-red)}
[data-dot-page] .dw-meta {display:grid;grid-template-columns:max-content 1fr;gap:8px 18px;margin:0}
[data-dot-page] .dw-meta dt {color:var(--dw-muted)}
[data-dot-page] .dw-meta dd {margin:0}
[data-dot-page] .dw-meta summary {color:var(--dw-brand);font-weight:400}
[data-dot-page] .dw-pill.good {background:color-mix(in srgb,var(--dw-green) 9%,transparent)}
[data-dot-page] .dw-pill.bad {background:color-mix(in srgb,var(--dw-red) 9%,transparent)}
[data-dot-page] .dw-records {border-top:1px solid var(--dw-stroke)}
[data-dot-page] .dw-record {border-bottom:1px solid var(--dw-stroke)}
[data-dot-page] .dw-record-head {display:flex;gap:12px;align-items:center;padding:14px 10px;border:0;border-radius:9px;width:100%;text-align:left;background:transparent}
[data-dot-page] .dw-record-head:is(:hover,[aria-expanded=true]) {background:var(--dw-hover)}
[data-dot-page] .dw-record-head[aria-expanded=true] svg {transform:rotate(90deg)}
[data-dot-page] .dw-record-head .dw-svg {color:var(--dw-muted)}
[data-dot-page] .dw-record-title {display:grid;flex:1;gap:3px}
[data-dot-page] .dw-record-title strong {font-weight:550;font-size:14px}
[data-dot-page] .dw-record-head .dw-pill {min-width:fit-content}
[data-dot-page] .dw-record-detail {padding:14px 14px 22px}
[data-dot-page] .dw-record-detail dd {font-variant-numeric:tabular-nums;user-select:text}
[data-dot-page] .dw-timeline {display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,145px),1fr));gap:10px;font-variant-numeric:tabular-nums}
[data-dot-page] .dw-timeline>div {padding-left:10px;border-left:2px solid var(--dw-stroke)}
[data-dot-page] .dw-delivery {border-top:1px solid var(--dw-stroke);padding-top:12px}
[data-dot-page] .dw-delivery strong {font-weight:500}
[data-dot-page] .dw-segment {display:flex;flex-wrap:wrap;gap:2px;background:var(--dw-hover);border-radius:9px;padding:3px}
[data-dot-page] .dw-segment button {background:none;border:none;border-radius:7px;color:var(--dw-muted);padding:4px 11px}
[data-dot-page] .dw-segment button:is(:hover,[aria-pressed=true]) {color:var(--dw-fg)}
[data-dot-page] .dw-segment button[aria-pressed=true] {background:var(--dw-bg);font-weight:550;box-shadow:0 1px 4px #0001}
[data-dot-page] .dw-tools select {max-width:180px;min-height:33px}
[data-dot-page] .dw-search {appearance:none;width:220px;color:inherit;min-height:33px;padding:5px 10px;border-radius:9px;border:1px solid var(--dw-stroke);background:transparent}
[data-dot-page] .dw-environment {padding:12px 14px;border:1px solid var(--dw-stroke);border-radius:11px}
[data-dot-page] .dw-environment .dw-meta {grid-template-columns:minmax(0,1fr) minmax(0,2fr)}
@container dot-work (max-width:780px) {
 [data-dot-page] .dw-tools {width:100%}
 [data-dot-page] .dw-tools select {max-width:40%}
 [data-dot-page] .dw-search {flex:1}
 [data-dot-page] .dw-segment button {padding-inline:8px}
 [data-dot-page] .dw-record-head {gap:6px;padding-inline:2px}
 [data-dot-page] .dw-record-detail {padding-inline:6px}
}
[data-dot-page] .dw-editor fieldset {max-width:720px;gap:20px}
[data-dot-page] .dw-editor .dw-field {gap:8px}
[data-dot-page] .dw-editor .dw-column.tight {gap:9px}
[data-dot-page] .dw-editor .dw-rule {padding-top:18px}
[data-dot-page] .dw-editor .dw-check {padding-block:2px}
[data-dot-page] .dw-editor .dw-rule.dw-tail {padding-bottom:4px}
[data-dot-page] .dw-head:has(p) {gap:6px}
[data-dot-page] .dw-editor .dw-message {position:sticky;bottom:0;background:var(--dw-bg);border:1px solid var(--dw-stroke)}
@container dot-work (max-width:520px){
 [data-dot-page] .dw-count {display:none}
 [data-dot-page] h2 {font-size:18px}
 [data-dot-page] .dw-heading .dw-feature {display:none}
 [data-dot-page] .dw-connections article {padding:14px}
 [data-dot-page] .dw-tabs {gap:clamp(10px,4cqi,20px);font-size:13px}
 [data-dot-page] .dw-head {gap:14px}
 [data-dot-page] .dw-meta {gap:6px 10px}
}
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
