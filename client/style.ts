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
[data-dot-panel] .dw-empty p {max-width:500px;text-wrap:balance}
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
[data-dot-page] :is(.dw-head,.dw-panel) {width:min(100%,1210px);margin:0 auto;padding-inline:clamp(16px,4cqi,40px)}
[data-dot-page] .dw-head {padding-top:clamp(14px,3cqi,32px);display:flex;flex-direction:column;gap:24px}
[data-dot-page] .dw-heading {gap:10px}
[data-dot-page] h2 {color:var(--dw-fg);margin:0;font:inherit;font-weight:650;font-size:21px;letter-spacing:-.02em}
[data-dot-page] .dw-heading .dw-feature {width:34px;height:34px;border-radius:10px}
[data-dot-page] .dw-count {font-size:12px;color:var(--dw-muted);font-variant-numeric:tabular-nums}
[data-dot-page] .dw-tabs {gap:24px;font-size:14px}
[data-dot-page] .dw-tabs button {padding-block:0 11px}
[data-dot-page] .dw-tabs button:hover {color:var(--dw-fg)}
[data-dot-page] .dw-tabs [aria-pressed=true]:before {background:var(--dw-brand)}
[data-dot-page] .dw-meta {display:grid;grid-template-columns:max-content 1fr;gap:8px 18px;margin:0}
[data-dot-page] .dw-meta dt {color:var(--dw-muted)}
[data-dot-page] .dw-meta dd {margin:0}
[data-dot-page] .dw-meta summary {color:var(--dw-brand);font-weight:400}
[data-dot-page] .dw-pill.good {background:color-mix(in srgb,var(--dw-green) 9%,transparent)}
[data-dot-page] .dw-pill.bad {background:color-mix(in srgb,var(--dw-red) 9%,transparent)}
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
[data-dot-page] {
 --dw-tint:color-mix(in srgb,var(--dw-brand) 9%,var(--dw-bg));
 --dw-soft:color-mix(in srgb,var(--dw-fg) 4%,var(--dw-bg));
 --dw-ok:color-mix(in srgb,var(--dw-green) 84%,var(--dw-fg));
}
[data-dot-page] .dw-head>.dw-column {gap:0}
[data-dot-page] .dw-bar {display:flex;align-items:center;padding:6px 6px 0;border-radius:12px 12px 0 0;background:var(--dw-soft);box-shadow:inset 0 -1px var(--dw-stroke)}
[data-dot-page] .dw-strip {display:flex;flex:0 1 var(--dw-rail);align-items:stretch;overflow-x:auto;scrollbar-width:none;overscroll-behavior-inline:contain}
[data-dot-page] .dw-strip::-webkit-scrollbar {display:none}
[data-dot-page] .dw-strip button {display:flex;align-items:center;position:relative;justify-content:flex-start;gap:8px;flex:0 1 232px;min-width:min(156px,56cqi);height:45px;background:none;color:var(--dw-muted);border:1px solid transparent;border-bottom:none;border-radius:10px 10px 0 0;padding:0 14px;white-space:nowrap;text-align:left}
[data-dot-page] .dw-strip button:focus-visible {outline-offset:-4px}
[data-dot-page] .dw-strip button:hover {background:var(--dw-hover)}
[data-dot-page] .dw-strip button[aria-selected=true] {background:var(--dw-bg);color:var(--dw-fg);border-color:var(--dw-stroke);box-shadow:inset 0 2px var(--dw-brand)}
[data-dot-page] .dw-strip button strong {overflow:hidden;text-overflow:ellipsis;font-weight:450}
[data-dot-page] .dw-strip button[aria-selected=true] strong {font-weight:650}
[data-dot-page] .dw-strip button:not([aria-selected=true]) + button:not([aria-selected=true]):before {content:'';height:16px;width:1px;background:var(--dw-stroke);position:absolute;left:0}
[data-dot-page] .dw-strip :is(.dw-attention,.dw-count) {font-size:11px;margin-left:auto;flex:none;font-weight:600}
[data-dot-page] .dw-bar>.dw-button {width:36px;height:36px;flex:none;margin-bottom:5px}
[data-dot-page] .dw-find {margin-left:auto}
[data-dot-page] .dw-dot {flex:none;width:7px;height:7px;border-radius:50%;background:var(--dw-muted)}
[data-dot-page] .dw-dot.ready {background:var(--dw-green)}
[data-dot-page] .dw-dot:is(.installing,.retrying,.connecting) {background:var(--dw-warn)}
[data-dot-page] .dw-dot.error {background:var(--dw-red)}
[data-dot-page] .dw-subbar {display:flex;align-items:center;justify-content:space-between;border-bottom:1px solid var(--dw-stroke);gap:10px}
[data-dot-page] .dw-tabs {flex:none;gap:26px;border:0}
[data-dot-page] .dw-tabs button {padding:15px 2px}
[data-dot-page] .dw-scope {display:flex;gap:6px;align-items:center;justify-content:flex-end;color:var(--dw-muted);font-size:12px}
[data-dot-page] .dw-scope strong {color:var(--dw-fg)}
[data-dot-page] .dw-pill {padding:3px 8px;border-radius:6px;flex:none;font-weight:550;font-size:11px}
[data-dot-page] .dw-pill:before {display:none}
[data-dot-page] .dw-pill.attention {background:color-mix(in srgb,currentColor 11%,transparent)}
[data-dot-page] .dw-pill.good {color:var(--dw-ok)}
[data-dot-page] .dw-column {gap:16px}
[data-dot-page] .dw-column.tight {gap:4px}
[data-dot-page] .dw-dialog {width:min(590px,92vw);max-height:86dvh;padding:0;background:var(--dw-bg);color:var(--dw-fg);border:1px solid var(--dw-stroke);border-radius:16px;margin:auto;box-shadow:0 24px 72px #0002;overscroll-behavior:contain}
[data-dot-page] .dw-dialog:has(pre) {width:min(850px,94vw)}
[data-dot-page] .dw-dialog::backdrop {background:#11182750}
[data-dot-page] .dw-dialog-body {padding:20px}
[data-dot-page] .dw-found {display:flex;flex-direction:column;max-height:50dvh;overflow:auto}
[data-dot-page] .dw-found button {display:flex;align-items:center;gap:11px;text-align:left;border:0;border-radius:8px;background:none;padding:11px}
[data-dot-page] .dw-found button:hover {background:var(--dw-hover)}
[data-dot-page] .dw-found button[aria-selected=true] {background:var(--dw-tint)}
[data-dot-page] .dw-search {display:flex;align-items:center;gap:9px;min-height:40px;padding:6px 11px;background:var(--dw-soft);border:1px solid transparent;color:var(--dw-muted);border-radius:10px}
[data-dot-page] .dw-search input {flex:1;color:var(--dw-fg);border:0;background:none;padding:0;outline:0;box-shadow:none}
[data-dot-page] .dw-search:focus-within {border-color:var(--dw-brand)}
[data-dot-page] .dw-split {display:grid;grid-template-columns:minmax(245px,30%) minmax(0,1fr);gap:26px}
[data-dot-page] .dw-side {padding-right:20px;border-right:1px solid var(--dw-stroke);gap:10px}
[data-dot-page] .dw-side>.dw-between {padding-left:10px}
[data-dot-page] .dw-side select {border-color:transparent;color:var(--dw-muted)}
[data-dot-page] .dw-items {display:flex;flex-direction:column;gap:3px}
[data-dot-page] .dw-items button {text-align:left;border:0;background:none;border-radius:9px;padding:12px;display:grid;gap:4px}
[data-dot-page] .dw-items button:hover {background:var(--dw-hover)}
[data-dot-page] .dw-items button[aria-current=true] {background:var(--dw-tint);color:var(--dw-brand)}
[data-dot-page] .dw-items strong {flex:1}
[data-dot-page] .dw-work-detail {gap:21px;padding-top:3px}
[data-dot-page] .dw-work-detail>div:first-child h3 {font-size:18px}
[data-dot-page] .dw-work-detail>div:first-child>.dw-column {flex:1 1 170px}
[data-dot-page] .dw-progress {display:flex;gap:3px;height:5px;border-radius:6px;overflow:hidden;margin-bottom:5px}
[data-dot-page] .dw-progress span {flex:1;background:var(--dw-stroke)}
[data-dot-page] .dw-progress .busy {background:var(--dw-brand)}
[data-dot-page] .dw-progress .failed {background:var(--dw-red)}
[data-dot-page] .dw-progress .cancelled {background:var(--dw-muted)}
[data-dot-page] .dw-progress .hold {background:#f3b950}
[data-dot-page] .dw-progress .done {background:#21b17f}
[data-dot-page] .dw-impact {display:flex;align-items:flex-start;gap:10px;background:var(--dw-soft);padding:16px;border-radius:11px}
[data-dot-page] .dw-impact .dw-svg {margin-top:2px}
[data-dot-page] .dw-impact strong {flex:none}
[data-dot-page] .dw-impact.warn {background:color-mix(in srgb,#ffb329 11%,var(--dw-bg))}
[data-dot-page] .dw-impact.warn :is(strong,.dw-svg){color:color-mix(in srgb,var(--dw-warn) 69%,var(--dw-fg))}
[data-dot-page] .dw-impact .dw-flow {margin-top:6px}
[data-dot-page] .dw-button.link {border-color:transparent;color:var(--dw-brand);padding-inline:5px}
[data-dot-page] .dw-line {border-bottom:1px solid var(--dw-stroke);display:flex;flex-direction:column;padding:14px 2px;gap:10px}
[data-dot-page] .dw-line>.dw-between>.dw-column:first-child {flex:1 1 190px}
[data-dot-page] :is(.dw-inset,.dw-preview,pre){padding:14px;border-radius:10px;background:var(--dw-soft)}
[data-dot-page] :is(pre,.dw-preview) {margin:0;white-space:pre-wrap;overflow:auto;max-height:44dvh;user-select:text;overflow-wrap:anywhere}
[data-dot-page] pre {font:12px/1.7 var(--ds-font-family-code,ui-monospace,monospace)}
[data-dot-page] .dw-record-head {width:100%;text-align:left;display:flex;gap:10px;align-items:center;background:none;border:0;border-radius:10px;padding:14px 9px}
[data-dot-page] .dw-record-head:hover {background:var(--dw-soft)}
[data-dot-page] .dw-record-head>.dw-column {flex:1}
[data-dot-page] .dw-record-head[aria-expanded=true] svg {transform:rotate(90deg)}
[data-dot-page] .dw-bundle {border-bottom:1px solid var(--dw-stroke)}
[data-dot-page] .dw-bundle>.dw-column {padding:6px 14px 20px}
[data-dot-page] .dw-timeline {display:grid}
[data-dot-page] .dw-fact {display:flex;align-items:flex-start;gap:12px;position:relative;padding-bottom:20px}
[data-dot-page] .dw-fact>.dw-column {flex:1}
[data-dot-page] .dw-fact time {font-variant-numeric:tabular-nums;color:var(--dw-muted);font-size:12px}
[data-dot-page] .dw-fact:not(:last-child):before {content:'';position:absolute;left:11px;width:1px;background:var(--dw-stroke);top:24px;bottom:0}
[data-dot-page] .dw-bullet {display:grid;place-items:center;flex:none;width:24px;height:24px;background:var(--dw-soft);color:var(--dw-muted);border-radius:50%}
[data-dot-page] .dw-bullet.good {color:var(--dw-ok);background:color-mix(in srgb,currentColor 9%,transparent)}
[data-dot-page] .dw-bullet.bad {color:var(--dw-red)}
[data-dot-page] .dw-editor .dw-impact {flex-direction:column}
[data-dot-page] .dw-editor {width:min(100%,740px);margin-inline:auto}
@container dot-work (max-width:760px){
 [data-dot-page] .dw-split {grid-template-columns:1fr;gap:17px}
 [data-dot-page] .dw-side {border-right:none;padding:0}
 [data-dot-page] .dw-items {max-height:175px;overflow:auto;overscroll-behavior:contain}
 [data-dot-page] .dw-subbar {flex-direction:column;align-items:flex-start;gap:0}
 [data-dot-page] .dw-tabs {width:100%;justify-content:space-between;gap:4px}
 [data-dot-page] .dw-tabs button {padding:11px 2px}
 [data-dot-page] .dw-scope {padding-block:8px;justify-content:flex-start;flex-wrap:wrap}
 [data-dot-page] .dw-scope strong {max-height:4.8em;overflow:auto}
 [data-dot-page] .dw-strip button {padding-inline:9px;gap:6px}
 [data-dot-page] .dw-fact time {width:83px;text-align:right}
 [data-dot-page] .dw-fact {padding-bottom:13px;gap:8px}
 [data-dot-page] .dw-fact .dw-column {gap:2px}
 [data-dot-page] .dw-dialog-body {padding:15px}
 [data-dot-page] .dw-header-label {max-width:100%}
 [data-dot-page] .dw-head {padding-top:12px;gap:13px}
 [data-dot-page] .dw-panel {padding-top:14px}
 [data-dot-page] .dw-bundle>.dw-column {padding-inline:3px}
 [data-dot-page] .dw-button {min-height:34px}
 [data-dot-page] .dw-search {width:100%}
 [data-dot-page] .dw-work-detail {gap:13px}
}
`
