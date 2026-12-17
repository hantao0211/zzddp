/** Shared by the in-app preview, browser printing and the downloadable PDF. */
export const practiceSheetCSS = `
@page { size:A4; margin:15mm; }
@page xiaobu-practice { size:A4; margin:15mm; }
.practice-document-sheet,.practice-document-sheet * { box-sizing:border-box; }
.practice-document-sheet { max-width:180mm; margin:0 auto; color:#222; background:#fff; font:15px/1.55 "Songti SC","SimSun","WenQuanYi Zen Hei",serif; overflow-wrap:anywhere; }
body.practice-document-sheet { margin:20px auto; padding:0 12px; }
.practice-document-heading .xb-paper-code { float:right; display:block; width:25mm; height:25mm; margin:0 0 2mm 2mm; background:white; shape-rendering:crispEdges; }
.practice-document-heading .xb-paper-id { font:11px/1.4 monospace; color:#333; }
.practice-document-heading { min-height:28mm; border-bottom:1px solid #444; padding-bottom:8px; }
.practice-document-heading p { margin:3px 0; font-size:12px; }
.practice-document-heading :is(h1,h2) { display:block; margin:0 0 5px; font-size:22px; line-height:1.3; }
.practice-document-sheet article { break-inside:avoid; margin-top:14px; }
.practice-document-sheet article :is(h2,h3) { margin:0; font-size:16px; line-height:1.55; font-weight:500; white-space:pre-wrap; overflow-wrap:anywhere; }
.practice-document-sheet article.xb-worksheet-question { border-bottom:1px dashed #aaa; }
.practice-document-answer p { white-space:pre-wrap; margin:6px 0; color:#222; }
.practice-document-answer strong { display:block; font-size:13px; color:#584150; }
.practice-document-footer { font-size:11px; border-top:1px solid #aaa; margin-top:16px; padding-top:6px; }
@media print {
 body.practice-document-sheet { max-width:none; margin:0; padding:0; }
 .practice-print-output .practice-document-sheet { max-width:none; }
}
`;
