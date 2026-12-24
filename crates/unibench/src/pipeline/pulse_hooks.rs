//! Small, checked integration seams in the immutable Pulse reference.
//!
//! Each step names exact text in the reference. `Once` steps fail unless their anchor
//! occurs exactly once, so a changed reference cannot be patched silently; `All` steps
//! rewrite every occurrence, including none.

use crate::py::{PyErr, PyResult};

enum Step {
    Once(&'static str, &'static str),
    All(&'static str, &'static str),
}

/// In order:
/// - The site theme is applied before first paint, so a light-theme reader never sees
///   a dark frame. The integration layer owns every colour after that.
/// - Canvas ink and label type follow the site's design tokens when the integration
///   layer provides them; the reference palette is the fallback.
/// - Releases resolve configurations only by explicit `scoreModelIds`, never by name.
/// - Fields the reviewed registry did not recover read "Not recorded": absence is not a
///   publisher claim.
/// - Chapter titles, number formatting and source-count geometry follow the data.
/// - The kinetic reveal stays, but never replaces meaningful headings with random glyphs.
/// - Session export, restore and live pricing updates for the dashboard shell.
const STEPS: [Step; 26] = [
    Step::Once(
        r##"<meta name="theme-color" content="#111612">"##,
        r##"<meta name="theme-color" content="#0b0d12"><script>try{document.documentElement.dataset.theme=localStorage.getItem('unibench-theme-v2')==='light'?'light':'dark'}catch(e){document.documentElement.dataset.theme='dark'}</script>"##,
    ),
    Step::Once(
        r#"const paper=state.tone==='paper',rgb=paper?'45,70,48':'181,208,153',fg=paper?'39,59,43':'227,235,214',missing=paper?'155,82,53':'216,148,111';"#,
        r#"const paper=state.tone==='paper',pulseInk=globalThis.__PULSE_INK__?.(paper),rgb=pulseInk?.mark||(paper?'45,70,48':'181,208,153'),fg=pulseInk?.fg||(paper?'39,59,43':'227,235,214'),missing=pulseInk?.missing||(paper?'155,82,53':'216,148,111');"#,
    ),
    Step::Once(
        r#"const paper=s.tone==='paper',rgb=paper?'44,69,61':'192,213,173',white=paper?'21,34,32':'237,237,223',amber=paper?'152,86,40':'230,168,111';"#,
        r#"const paper=s.tone==='paper',pulseInk=globalThis.__PULSE_INK__?.(paper),rgb=pulseInk?.line||(paper?'44,69,61':'192,213,173'),white=pulseInk?.fg||(paper?'21,34,32':'237,237,223'),amber=pulseInk?.mark||(paper?'152,86,40':'230,168,111');"#,
    ),
    Step::Once(
        r#"ctx.font=`${size}px 'SFMono-Regular',Consolas,monospace`"#,
        r#"ctx.font=`${size}px ${globalThis.__PULSE_INK__?.()?.font||"'SFMono-Regular',Consolas,monospace"}`"#,
    ),
    Step::Once(
        r#"const registry=validateRegistry(raw),byName=new Map(index.data.models.map(m=>[m.name.toLowerCase(),m]));"#,
        r#"const registry=validateRegistry(raw);"#,
    ),
    Step::Once(
        r#"const snap=index.maps.models.get(m.modelId)||index.maps.models.get(m.id)||byName.get(m.name.toLowerCase())||null;
  const observations=snap?index.data.observations.filter(o=>o.modelId===snap.id):[];"#,
        r#"const ids=(m.scoreModelIds||[]).filter(id=>index.maps.models.has(id)),snap=index.maps.models.get(ids[0])||null;
  const observations=index.data.observations.filter(o=>ids.includes(o.modelId));"#,
    ),
    Step::All(r#"'Not published'"#, r#"'Not recorded'"#),
    Step::All(r#"esc(m.releaseDate)"#, r#"esc(m.releaseDate||'Date unconfirmed')"#),
    Step::All(r#"esc(m.releaseDate.slice(5))"#, r#"esc(m.releaseDate?m.releaseDate.slice(5):'—')"#),
    Step::All(
        r#"FRONTIER REGISTRY / VERIFIED ${esc(frontier.asOf)}"#,
        r#"FRONTIER REGISTRY / UPDATED ${esc(frontier.asOf)}"#,
    ),
    Step::All(r#"['Model/API id','modelId']"#, r#"['Registry identity','modelId']"#),
    Step::Once(
        r#"const clamp=(n,a=0,b=1)=>Math.min(b,Math.max(a,n));"#,
        r#"[['Field','Not a score. A system.'],['Origins','Everything starts somewhere.'],['Absence','Read between the numbers.'],['Context','Look closer. Then decide.'],['Compare','Beyond the leaderboard.'],['Lineage','A number is not enough.'],['Workflow','Intention into action.'],['Scenario','Change the assumptions. See the consequences.']].forEach(([short,title],i)=>Object.assign(CHAPTERS[i],{short,title}));
const clamp=(n,a=0,b=1)=>Math.min(b,Math.max(a,n));"#,
    ),
    Step::Once(r#"Number(n).toFixed(n<1?2:0)"#, r#"new Intl.NumberFormat('en',{maximumFractionDigits:6}).format(n)"#),
    Step::Once(r#"a=s/17*Math.PI*2"#, r#"a=s/index.data.sources.length*Math.PI*2"#),
    Step::Once(r#"x=.045+s*.055+col*.0043"#, r#"x=.045+s*(.88/Math.max(1,index.data.sources.length-1))+col*.0043"#),
    Step::Once(
        r#"for(let k=0;k<17;k++){let a=k*Math.PI*2/17"#,
        r#"for(let k=0;k<index.data.sources.length;k++){let a=k*Math.PI*2/index.data.sources.length"#,
    ),
    Step::Once(r#"r.total/369*100"#, r#"r.total/Math.max(1,...reports.map(r=>r.total))*100"#),
    Step::All(
        r#"button,a,select,input,textarea,h1,h2,p,table"#,
        r#"button,a,select,input,textarea,label,output,summary,details,h1,h2,p,table,.policy-panel,.scenario-output,.scan-selects"#,
    ),
    Step::All(
        r#"button,a,select,input,textarea,h1,h2,p,dialog,table"#,
        r#"button,a,select,input,textarea,label,output,summary,details,h1,h2,p,dialog,table,.policy-panel,.scenario-output,.scan-selects"#,
    ),
    Step::Once(
        r#"if(reveal<1&&g!==' '){const threshold=(i/h.chars.length)*.55+.2;if(reveal<threshold)g=':/+*<>[]{}01_'[(i*7+Math.floor(reveal*16))%12];}"#,
        r#""#,
    ),
    Step::Once(
        r#"ASCII decoding, split-letter motion, word highlights."#,
        r#"Letter reveals, split-letter motion, word highlights."#,
    ),
    Step::Once(
        r#"if(restored.cell!==state.cell||restored.report!==state.report||restored.act!==state.act){state={...state,...restored};state.metric=current()?.benchmarkId||null;refresh();go(restored.act,0,false);}"#,
        r#"if(X.encode({...state,...restored})!==X.encode(state)){state={...state,...restored};state.metric=current()?.benchmarkId||null;layouts=X.makeLayouts(index,state.lens);refresh();go(restored.act,0,false);}"#,
    ),
    Step::Once(
        r#"function renderFrontierChrome(){const ordered=[...frontier.models].sort((a,b)=>b.releaseDate.localeCompare(a.releaseDate));"#,
        r#"function renderFrontierChrome(){const all=[...frontier.models].sort((a,b)=>b.releaseDate.localeCompare(a.releaseDate)),ordered=all.slice(0,8);const selected=all.find(m=>m.id===frontierSelected);if(selected&&!ordered.includes(selected))ordered[ordered.length-1]=selected;"#,
    ),
    Step::Once(
        r#"return {refresh,tick,toolHTML,afterTool,pulse,resize:()=>semantic.resize()"#,
        r#"function exportSession(){return {scanA,scanB,pairedMetric,scanner,snapshotA,frontierSelected,frontierA,frontierB,enabled,strength,layerState:{...layerState}};}
 function restoreSession(saved){if(!saved||typeof saved!=='object')return;
  const valid=id=>index.maps.observations.has(id)?id:null;
  const release=id=>frontier.models.some(m=>m.id===id);
  scanA=valid(saved.scanA);scanB=valid(saved.scanB);
  pairedMetric=index.maps.benchmarks.has(saved.pairedMetric)?saved.pairedMetric:null;
  scanner=saved.scanner===true;
  if(release(saved.frontierSelected))frontierSelected=saved.frontierSelected;
  if(release(saved.frontierA))frontierA=saved.frontierA;
  if(release(saved.frontierB))frontierB=saved.frontierB;
  enabled=saved.enabled!==false;strength=Number.isFinite(saved.strength)?Math.min(1,Math.max(0,saved.strength)):.72;
  for(const key of Object.keys(layerState))if(typeof saved.layerState?.[key]==='boolean')layerState[key]=saved.layerState[key];
  const base=saved.snapshotA;snapshotA=null;
  if(base&&index.maps.sources.has(base.report)&&index.maps.benchmarks.has(base.metric)){
   const r=L.evaluatePolicy(index,base.report,base.metric,L.sanitizePolicy(base.policy));
   snapshotA={report:r.report,metric:r.metric,baseCalls:r.baseCalls,maxUSD:r.maxUSD,policy:r.policy};
  }
  const s=api.getState();lastCell=s.cell;lastReport=s.report;lastKey='';
  $('#protocol-inline').hidden=!scanner;$('#matrix').hidden=scanner;
  $('#lab-show-scanner').setAttribute('aria-pressed',String(scanner));
  $('#lab-show-matrix').setAttribute('aria-pressed',String(!scanner));
  refresh();api.invalidate();
 }
 function updatePricing(rows){if(!Array.isArray(rows))return;
  for(const m of frontier.models){const price=rows.find(p=>p.modelId===(m.pricing?.modelId||m.scoreModelIds?.[0]||m.id));if(!price)continue;
   m.pricing=price;m.pricingVerifiedAt=price.verifiedAt;m.pricingSourceUrl=price.sourceUrl;m.pricingConditions=price.conditions;m.pricingTiers=price.tiers;
   const usd=price.priceStatus==='verified'&&price.currency==='USD';
   m.inputUSDPerMTok=usd&&Number.isFinite(price.input)?price.input:null;
   m.outputUSDPerMTok=usd&&Number.isFinite(price.output)?price.output:null;
  }
  if(document.querySelector('#tool-dialog')?.open&&document.querySelector('#tool-content .frontier-title'))api.renderTool();
 }
 return {exportSession,restoreSession,updatePricing,refresh,tick,toolHTML,afterTool,pulse,resize:()=>semantic.resize()"#,
    ),
    Step::Once(
        r#"window.__CONTINUUM__={index,getState:"#,
        r#"function exportSession(){return {schema:1,hash:X.encode(state),display:{chart:state.chart,sort:state.sort,kind:state.kind,isolate:state.isolate,intensity:state.intensity,motion:state.motion,textMotion:state.textMotion,read:state.read,window:state.window,originView:state.originView},lab:lab?.exportSession()};}
function restoreSession(saved){if(!saved||saved.schema!==1)return;
 const d=saved.display||{};
 if(['bars','spectrum','distribution'].includes(d.chart))state.chart=d.chart;
 if(['all','numeric','missing'].includes(d.kind))state.kind=d.kind;
 if(['columns','landscape'].includes(d.originView))state.originView=d.originView;
 for(const k of ['sort','isolate','motion','textMotion','read'])if(typeof d[k]==='boolean')state[k]=d[k];
 if(Number.isFinite(d.intensity))state.intensity=Math.max(0,Math.min(1,d.intensity));
 if(Number.isInteger(d.window))state.window=Math.max(0,Math.min(metrics().length-1,d.window));
 document.body.classList.toggle('read-mode',state.read);
 panels.forEach((p,i)=>{p.inert=!state.read&&i!==state.act;p.setAttribute('aria-hidden',String(p.inert));if(state.read)p.style.opacity='1';});
 $$('[data-kind]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.kind===state.kind)));
 $$('[data-chart]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.chart===state.chart)));
 refresh();lab?.restoreSession(saved.lab);measure();go(state.act,0,false);invalidate();
}
window.__CONTINUUM__={exportSession,restoreSession,index,getState:"#,
    ),
    Step::Once(
        r#"window.__LAB__={stats:()=>lab.stats(),"#,
        r#"window.__LAB__={updatePricing:rows=>lab.updatePricing(rows),stats:()=>lab.stats(),"#,
    ),
];

/// Old companion pages cannot resolve added observations, so the legacy links open the
/// current ledger instead.
const LEGACY_START: &str = "function legacyLinks(){";
const LEGACY_END: &str = "\nfunction selectCell(";
const LEGACY_LINKS: &str = r#"function legacyLinks(){const p=new URLSearchParams({view:'models',observation:state.cell||'',scoreSource:state.report});$('#legacy-link').href='/dashboard?view=continuum'+X.encode(state);$('#legacy-link').target='_top';$('#legacy-link').textContent='Open dashboard ↗';$('#theatre-link').href='/dashboard?'+p;$('#theatre-link').target='_top';$('#theatre-link').textContent='Exact evidence ↗';}"#;

/// Apply every integration seam to the reference HTML.
pub fn transform(mut html: String) -> PyResult<String> {
    for step in &STEPS {
        match *step {
            Step::Once(old, new) => {
                if html.matches(old).count() != 1 {
                    let anchor: String = old.chars().take(90).collect();
                    return Err(PyErr::value(format!("Pulse integration anchor changed: {anchor}")));
                }
                html = html.replace(old, new);
            }
            Step::All(old, new) => html = html.replace(old, new),
        }
    }
    let not_found = || PyErr::value("substring not found");
    let start = html.find(LEGACY_START).ok_or_else(not_found)?;
    let end = start + html[start..].find(LEGACY_END).ok_or_else(not_found)?;
    html.replace_range(start..end, LEGACY_LINKS);
    Ok(html)
}
