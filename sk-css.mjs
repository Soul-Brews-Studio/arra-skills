// sk-css.mjs: the page's styles, scoped under .sk so the rest of Studio is not restyled. Dark UI: color-scheme dark, thin
// scrollbars with a thumb a little lighter than the panel, the hand cursor on every clickable, cards with a full 1px border
// on all four sides (never a left stripe). Spacing (margin, padding, gap) uses 4 / 8 / 12 / 16 / 24 only.
export const CSS = `
.sk{--fg:#e8e6df;--dim:#8a8a93;--panel:rgba(16,18,26,.92);--line:rgba(255,255,255,.12);--accent:#7cc4ff;--warn:#f2b46d;--bad:#ff8a8a;--ok:#6fd4a0;
 --thumb:#2f323d;--thumb-hover:#3d4150;color-scheme:dark;color:var(--fg);font:13.5px/1.45 -apple-system,system-ui,sans-serif;
 container-type:inline-size;--edge:24px;--col:max(24px,calc((100% - 1200px) / 2 + 24px)); /* 1200 = Studio's page column */
 position:absolute;inset:0;display:flex;flex-direction:column;gap:12px;padding:16px var(--edge) 16px var(--col);overflow:hidden;min-width:0}
.sk *{box-sizing:border-box;scrollbar-width:thin;scrollbar-color:var(--thumb) transparent}
.sk > *{min-width:0}
.sk ::-webkit-scrollbar{width:10px;height:10px;background:transparent}
.sk ::-webkit-scrollbar-track,.sk ::-webkit-scrollbar-corner{background:transparent}
.sk ::-webkit-scrollbar-thumb{background:var(--thumb);border-radius:8px;border:2px solid transparent;background-clip:content-box}
.sk ::-webkit-scrollbar-thumb:hover{background:var(--thumb-hover);background-clip:content-box}
.sk button,.sk input,.sk textarea{font:inherit;color:inherit}
.sk button,.sk [role=button],.sk label,.sk summary{cursor:pointer}
.sk :is(button,input,textarea):focus-visible{outline:2px solid var(--accent);outline-offset:2px} /* 2: a focus ring offset, not spacing */
.sk-head{flex:none;display:flex;flex-wrap:wrap;align-items:center;gap:8px 12px}
.sk-head h1{margin:0;font-size:20px;font-weight:600;letter-spacing:.01em}
.sk-count{color:var(--dim);font-variant-numeric:tabular-nums}
.sk-chips{display:flex;flex-wrap:wrap;gap:8px;min-width:0;flex:1 1 0}
.sk-chip{display:inline-flex;align-items:center;gap:4px;font-size:11.5px;line-height:16px;padding:0 8px;border-radius:999px;border:1px solid var(--line);background:rgba(255,255,255,.04);color:var(--fg);max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-variant-numeric:tabular-nums}
.sk-chip.src{border-color:rgba(124,196,255,.45);background:rgba(124,196,255,.1);color:var(--accent)}
.sk-chip.ro{color:var(--dim)}.sk-chip.rw{border-color:rgba(111,212,160,.45);color:var(--ok)}.sk-chip.warn{border-color:rgba(242,180,109,.55);color:var(--warn)}
.sk-btn{display:inline-flex;align-items:center;justify-content:center;gap:4px;height:32px;padding:0 12px;border-radius:8px;border:1px solid var(--line);background:var(--panel);white-space:nowrap}
.sk-btn:hover:not(:disabled){border-color:rgba(255,255,255,.3)}.sk-btn:disabled{opacity:.4}
.sk-btn.pri{border-color:rgba(124,196,255,.55);color:var(--accent);background:rgba(124,196,255,.1)}
.sk-btn.bad{border-color:rgba(255,138,138,.55);color:var(--bad)}
.sk-main{flex:1 1 0;min-height:0;display:grid;grid-template-columns:minmax(0,420px) minmax(0,1fr);gap:16px}
.sk-colbox{min-height:0;min-width:0;display:flex;flex-direction:column;background:rgba(255,255,255,.02);border:1px solid var(--line);border-radius:12px;overflow:hidden}
.sk-search{flex:none;display:flex;align-items:center;gap:8px;margin:12px 12px 4px;height:32px;padding:0 12px;border:1px solid var(--line);border-radius:8px;background:var(--panel)}
.sk-search:focus-within{border-color:rgba(124,196,255,.55)}
.sk-search input{flex:1 1 auto;min-width:0;background:none;border:0;outline:0}
.sk-sub{flex:none;padding:4px 16px;color:var(--dim);font-size:12px}
.sk-scroll{flex:1 1 0;min-height:0;overflow-x:hidden;overflow-y:auto;overscroll-behavior:contain;padding:8px 12px 12px}
.sk-row{display:block;width:100%;margin:0 0 8px;padding:8px 12px;text-align:left;background:rgba(255,255,255,.03);border:1px solid var(--line);border-radius:8px;min-width:0}
.sk-row:hover{background:rgba(124,196,255,.08);border-color:rgba(255,255,255,.28)}
.sk-row[aria-current=true]{background:rgba(124,196,255,.1);border-color:rgba(124,196,255,.6)}
.sk-top{display:flex;align-items:center;gap:8px;min-width:0}
.sk-name{flex:1 1 auto;min-width:0;font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.sk-warn{flex:none;color:var(--warn)}
.sk-desc{margin-top:4px;color:var(--dim);font-size:12.5px;overflow:hidden;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow-wrap:anywhere}
.sk-rhead{flex:none;display:flex;flex-direction:column;gap:8px;padding:16px;border-bottom:1px solid var(--line);min-width:0}
.sk-rhead h2{margin:0;font-size:16px;font-weight:600;overflow-wrap:anywhere}
.sk-meta{display:flex;flex-wrap:wrap;align-items:center;gap:8px;color:var(--dim);font-size:12px;overflow-wrap:anywhere}
.sk-acts{display:flex;flex-wrap:wrap;align-items:center;gap:8px}
.sk-back{display:none}
.sk-lead{margin:0 0 12px;color:var(--fg);overflow-wrap:anywhere}
.sk-card{margin:0 0 12px;padding:12px;border:1px solid var(--line);border-radius:8px;background:rgba(255,255,255,.03);min-width:0}
.sk-card h3{margin:0 0 8px;font-size:11.5px;font-weight:500;color:var(--dim);text-transform:uppercase;letter-spacing:.08em}
.sk-file{display:flex;align-items:center;gap:8px;width:100%;min-width:0;padding:4px 8px;background:none;border:1px solid transparent;border-radius:8px;text-align:left}
.sk-file:hover{background:rgba(124,196,255,.08)}.sk-file[aria-current=true]{border-color:rgba(124,196,255,.6);background:rgba(124,196,255,.1)}
.sk-file .p{flex:1 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font:12.5px ui-monospace,SFMono-Regular,Menlo,monospace}
.sk-file .m{flex:none;color:var(--dim);font-size:11.5px;font-variant-numeric:tabular-nums}
.sk-prose{white-space:pre-wrap;overflow-wrap:anywhere;line-height:1.6;margin:0 0 12px}
.sk-code{margin:0 0 12px;padding:12px;white-space:pre-wrap;overflow-wrap:anywhere;font:12.5px/1.55 ui-monospace,SFMono-Regular,Menlo,monospace;border:1px solid var(--line);border-radius:8px;background:rgba(0,0,0,.35);color:#d6d3c9}
.sk-form{display:flex;flex-direction:column;gap:12px}
.sk-form label{display:flex;flex-direction:column;gap:4px;color:var(--dim);font-size:12px}
.sk-form input,.sk-form textarea{width:100%;padding:8px 12px;border:1px solid var(--line);border-radius:8px;background:var(--panel);color:var(--fg)}
.sk-form textarea{min-height:240px;resize:vertical;font:12.5px/1.55 ui-monospace,SFMono-Regular,Menlo,monospace}
.sk-form input:focus,.sk-form textarea:focus{border-color:rgba(124,196,255,.55);outline:0}
.sk-err{margin:0;padding:8px 12px;border:1px solid rgba(255,138,138,.55);border-radius:8px;color:var(--bad);overflow-wrap:anywhere}
.sk-ok{margin:0 0 12px;padding:8px 12px;border:1px solid rgba(111,212,160,.55);border-radius:8px;color:var(--ok);overflow-wrap:anywhere}
.sk-state{padding:24px 12px;color:var(--dim);text-align:center;overflow-wrap:anywhere}.sk-state b{display:block;color:var(--fg);font-weight:600;margin-bottom:4px}.sk-state.error b{color:var(--bad)}
.sk-state .sk-btn{margin-top:12px}.sk-note{padding:8px 12px;color:var(--dim);text-align:center}
.sk-skel{display:flex;flex-direction:column;gap:8px;padding:8px 0}.sk-skel i{display:block;height:48px;border-radius:8px;background:rgba(255,255,255,.05)}.sk-skel i:nth-child(3n){width:72%}
@container (max-width:760px){
 .sk{--edge:12px;--col:12px;padding:12px}
 .sk-main{grid-template-columns:minmax(0,1fr)}
 .sk-main[data-open=true] .sk-listcol,.sk-main:not([data-open=true]) .sk-readcol{display:none}
 .sk-back{display:inline-flex}
}
@media (prefers-reduced-motion:no-preference){.sk-row,.sk-btn,.sk-file{transition:background .12s,border-color .12s}.sk-skel i{animation:skpulse 1.2s ease-in-out infinite}}
@keyframes skpulse{0%,100%{opacity:.5}50%{opacity:1}}`;
