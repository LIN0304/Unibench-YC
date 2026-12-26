"""Small, checked integration seams in the immutable Pulse reference."""

from html import escape
import json
import re


def transform(html: str) -> str:
    def replace(old: str, new: str) -> None:
        nonlocal html
        if html.count(old) != 1:
            raise ValueError(f"Pulse integration anchor changed: {old[:90]}")
        html = html.replace(old, new)

    # The site is dark only (docs/COSMIC.md), said before first paint. The
    # integration layer owns every colour after that.
    replace(
        '<meta name="theme-color" content="#111612">',
        '<meta name="theme-color" content="#050403">'
        "<script>document.documentElement.dataset.theme='dark'</script>",
    )
    # Compare opens ranked by value, so its rank column reads 1, 2, 3. The
    # sort button puts the report's own order back; a saved session keeps its.
    replace("chart:'bars',sort:false", "chart:'bars',sort:true")
    # The most calls a plan can take reaches four digits: "2,800".
    replace("${step('MAX WITH RETRIES',String(r.maxCalls),2)}", "${step('MAX WITH RETRIES',r.maxCalls.toLocaleString('en'),2)}")
    # A preset is a level of care: models, checks and retries per item. The
    # reference also reset the cutoff, the item count, the reader's own time
    # and cost, and the conditions switch, without saying so.
    replace(
        "api.setPolicy(L.POLICY_PRESETS[b.dataset.policyPreset],true)",
        "const {fanout,checks,retries}=L.POLICY_PRESETS[b.dataset.policyPreset];api.setPolicy({...policy(),fanout,checks,retries},true)",
    )
    # Canvas ink and label type follow the site's design tokens when the
    # integration layer provides them; the reference palette is the fallback.
    replace(
        "const paper=state.tone==='paper',rgb=paper?'45,70,48':'181,208,153',fg=paper?'39,59,43':'227,235,214',missing=paper?'155,82,53':'216,148,111';",
        "const paper=state.tone==='paper',pulseInk=globalThis.__PULSE_INK__?.(paper),rgb=pulseInk?.mark||(paper?'45,70,48':'181,208,153'),fg=pulseInk?.fg||(paper?'39,59,43':'227,235,214'),missing=pulseInk?.missing||(paper?'155,82,53':'216,148,111');",
    )
    replace(
        "const paper=s.tone==='paper',rgb=paper?'44,69,61':'192,213,173',white=paper?'21,34,32':'237,237,223',amber=paper?'152,86,40':'230,168,111';",
        "const paper=s.tone==='paper',pulseInk=globalThis.__PULSE_INK__?.(paper),rgb=pulseInk?.line||(paper?'44,69,61':'192,213,173'),white=pulseInk?.fg||(paper?'21,34,32':'237,237,223'),amber=pulseInk?.mark||(paper?'152,86,40':'230,168,111');",
    )
    replace(
        "ctx.font=`${size}px 'SFMono-Regular',Consolas,monospace`",
        "ctx.font=`${size}px ${globalThis.__PULSE_INK__?.()?.font||\"'SFMono-Regular',Consolas,monospace\"}`",
    )

    replace(
        "const registry=validateRegistry(raw),byName=new Map(index.data.models.map(m=>[m.name.toLowerCase(),m]));",
        "const registry=validateRegistry(raw);",
    )
    replace(
        "const snap=index.maps.models.get(m.modelId)||index.maps.models.get(m.id)||byName.get(m.name.toLowerCase())||null;\n  const observations=snap?index.data.observations.filter(o=>o.modelId===snap.id):[];",
        "const ids=(m.scoreModelIds||[]).filter(id=>index.maps.models.has(id)),snap=index.maps.models.get(ids[0])||null;\n  const observations=index.data.observations.filter(o=>ids.includes(o.modelId));",
    )
    # These fields were not recovered in the reviewed registry; absence is not a publisher claim.
    html = html.replace("'Not published'", "'Not recorded'")
    html = html.replace("esc(m.releaseDate)", "esc(m.releaseDate||'Date unconfirmed')")
    html = html.replace("esc(m.releaseDate.slice(5))", "esc(m.releaseDate?m.releaseDate.slice(5):'—')")
    html = html.replace("FRONTIER REGISTRY / VERIFIED ${esc(frontier.asOf)}", "FRONTIER REGISTRY / UPDATED ${esc(frontier.asOf)}")
    html = html.replace("['Model/API id','modelId']", "['Registry identity','modelId']")
    replace(
        "const clamp=(n,a=0,b=1)=>Math.min(b,Math.max(a,n));",
        """[['Field','Not a score. A system.'],['Origins','Everything starts somewhere.'],['Absence','Read between the numbers.'],['Context','Look closer. Then decide.'],['Compare','Beyond the leaderboard.'],['Lineage','A number is not enough.'],['Workflow','Intention into action.'],['Scenario','Change the assumptions. See the consequences.']].forEach(([short,title],i)=>Object.assign(CHAPTERS[i],{short,title}));
const clamp=(n,a=0,b=1)=>Math.min(b,Math.max(a,n));""",
    )
    replace("Number(n).toFixed(n<1?2:0)", "new Intl.NumberFormat('en',{maximumFractionDigits:6}).format(n)")
    replace("a=s/17*Math.PI*2", "a=s/index.data.sources.length*Math.PI*2")
    replace("x=.045+s*.055+col*.0043", "x=.045+s*(.88/Math.max(1,index.data.sources.length-1))+col*.0043")
    replace("for(let k=0;k<17;k++){let a=k*Math.PI*2/17", "for(let k=0;k<index.data.sources.length;k++){let a=k*Math.PI*2/index.data.sources.length")
    replace("r.total/369*100", "r.total/Math.max(1,...reports.map(r=>r.total))*100")
    replace("button,a,select,input,textarea,h1,h2,p,table", "button,a,select,input,textarea,label,output,summary,details,h1,h2,p,table,.policy-panel,.scenario-output,.scan-selects")
    replace("button,a,select,input,textarea,h1,h2,p,dialog,table", "button,a,select,input,textarea,label,output,summary,details,h1,h2,p,dialog,table,.policy-panel,.scenario-output,.scan-selects")
    # Keep the kinetic reveal, but never replace meaningful headings with random glyphs.
    replace("if(reveal<1&&g!==' '){const threshold=(i/h.chars.length)*.55+.2;if(reveal<threshold)g=':/+*<>[]{}01_'[(i*7+Math.floor(reveal*16))%12];}", "")
    replace("ASCII decoding, split-letter motion, word highlights.", "Letter reveals, split-letter motion, word highlights.")
    replace(
        "if(restored.cell!==state.cell||restored.report!==state.report||restored.act!==state.act){state={...state,...restored};state.metric=current()?.benchmarkId||null;refresh();go(restored.act,0,false);}",
        "if(X.encode({...state,...restored})!==X.encode(state)){state={...state,...restored};state.metric=current()?.benchmarkId||null;layouts=X.makeLayouts(index,state.lens);refresh();go(restored.act,0,false);}",
    )
    replace(
        "function renderFrontierChrome(){const ordered=[...frontier.models].sort((a,b)=>b.releaseDate.localeCompare(a.releaseDate));",
        "function renderFrontierChrome(){const all=[...frontier.models].sort((a,b)=>b.releaseDate.localeCompare(a.releaseDate)),ordered=all.slice(0,8);const selected=all.find(m=>m.id===frontierSelected);if(selected&&!ordered.includes(selected))ordered[ordered.length-1]=selected;",
    )

    replace(
        "return {refresh,tick,toolHTML,afterTool,pulse,resize:()=>semantic.resize()",
        """function exportSession(){return {scanA,scanB,pairedMetric,scanner,snapshotA,frontierSelected,frontierA,frontierB,enabled,strength,layerState:{...layerState}};}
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
 return {exportSession,restoreSession,updatePricing,refresh,tick,toolHTML,afterTool,pulse,resize:()=>semantic.resize()""",
    )
    replace(
        "window.__CONTINUUM__={index,getState:",
        """function exportSession(){return {schema:1,hash:X.encode(state),display:{chart:state.chart,sort:state.sort,kind:state.kind,isolate:state.isolate,intensity:state.intensity,motion:state.motion,textMotion:state.textMotion,read:state.read,window:state.window,originView:state.originView},lab:lab?.exportSession()};}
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
window.__CONTINUUM__={exportSession,restoreSession,index,getState:""",
    )
    replace("window.__LAB__={stats:()=>lab.stats(),", "window.__LAB__={updatePricing:rows=>lab.updatePricing(rows),stats:()=>lab.stats(),")
    # Old companion pages cannot resolve added observations. Use the current ledger.
    start = "function legacyLinks(){"
    end = "\nfunction selectCell("
    a, b = html.index(start), html.index(end, html.index(start))
    html = html[:a] + """function legacyLinks(){const p=new URLSearchParams({view:'models',observation:state.cell||'',scoreSource:state.report});$('#legacy-link').href='/dashboard?view=continuum'+X.encode(state);$('#legacy-link').target='_top';$('#legacy-link').textContent='Open dashboard ↗';$('#theatre-link').href='/dashboard?'+p;$('#theatre-link').target='_top';$('#theatre-link').textContent='Exact evidence ↗';}
""".rstrip() + html[b:]

    # Scroll scenes between the chapters (pulse/scenes.js). Without them each
    # seam answers nothing and the reference's own numbers stand.
    replace("position=X.timeline(scrollY,offsets);", "position=globalThis.__PULSE_PLACE__?.(scrollY,offsets)||X.timeline(scrollY,offsets);")
    replace("const progress=Math.min(1,(act+local)/7);", "const progress=position.progress??Math.min(1,(act+local)/7);")
    replace("$('#story-scrub').value=String((act+local)*1000);", "$('#story-scrub').value=String((position.progress===undefined?act+local:progress*7)*1000);")
    replace(
        "scrollTo({top:(offsets[act]||0)+(offsets[1]||innerHeight*1.9)*X.clamp(local),behavior:'instant'})",
        "scrollTo({top:globalThis.__PULSE_SPOT__?.(act,X.clamp(local),offsets)??(offsets[act]||0)+(offsets[1]||innerHeight*1.9)*X.clamp(local),behavior:'instant'})",
    )
    replace(
        "scrollTo(0,offsets[k]+(offsets[1]||innerHeight*1.9)*(v-k));",
        "scrollTo(0,globalThis.__PULSE_SPOT__?.(k,v-k,offsets,true)??offsets[k]+(offsets[1]||innerHeight*1.9)*(v-k));",
    )
    # The tour gives a longer page more time: five seconds a screen.
    replace("duration:64000}", "duration:globalThis.__PULSE_SCENES__?.state().live?Math.max(64000,offsets[7]/innerHeight*5000):64000}")
    # Behind a scene the field rests: its last frame is kept, not redrawn.
    replace("if(!state.read&&world){let sceneLayouts", "if(!state.read&&world&&!(position.scene>=0&&position.p>.12&&position.p<.88)){let sceneLayouts")
    # Seams for the per-area modules (/continuum/pulse/). S1-S7 behave exactly
    # as before until a module opts in through the kit; S8-S9 hold every
    # readiness signal until the page is complete (upgrade spec §2.4 and §2.7).
    # S1: text surfaces that modules lay over the field never pick a canvas mark.
    replace(
        "button,a,select,input,textarea,label,output,summary,details,h1,h2,p,table,.policy-panel,.scenario-output,.scan-selects",
        "button,a,select,input,textarea,label,output,summary,details,h1,h2,p,table,.policy-panel,.scenario-output,.scan-selects,.pj-surface",
    )
    replace(
        "button,a,select,input,textarea,label,output,summary,details,h1,h2,p,dialog,table,.policy-panel,.scenario-output,.scan-selects",
        "button,a,select,input,textarea,label,output,summary,details,h1,h2,p,dialog,table,.policy-panel,.scenario-output,.scan-selects,.pj-surface",
    )
    # S2: a module may ink each cell (markFor) and draw missing cells hollow.
    # It may also ink the missing cells (missingFor) and map a cell's alpha
    # (alphaFor, given the story's own alpha): every present cell's, and a
    # missing cell's once the module inks those too, so a missing cell is
    # never given one module's alpha in the story's own slate. Without these
    # the canvas draws exactly as before.
    replace(
        "ctx.fillStyle=`rgba(${p.missing?missing:rgb},${p.a*.82})`;if(ascii){ctx.fillText(p.missing?'?':'+',p.x,p.y);}else{ctx.fillRect(p.x-p.r,p.y-p.r,p.r*2,p.r*2);",
        "const cellInk=p.missing?(pulseInk?.missingFor?.(p.id)||missing):(pulseInk?.markFor?.(p.id)||rgb),cellA=pulseInk?.alphaFor&&(!p.missing||pulseInk.missingFor)?pulseInk.alphaFor(p.a):p.a;ctx.fillStyle=`rgba(${cellInk},${cellA*.82})`;if(ascii){ctx.fillText(p.missing?'?':'+',p.x,p.y);}else if(p.missing&&pulseInk?.hollow){ctx.strokeStyle=`rgba(${cellInk},${Math.min(1,cellA*.95)})`;ctx.lineWidth=1;if(p.r<1.5)ctx.strokeRect(p.x-p.r+.5,p.y-p.r+.5,Math.max(1,p.r*2-1),Math.max(1,p.r*2-1));else{honeycell(p.x,p.y,p.r-.5);ctx.stroke();}}else if(p.r>=1.5){honeycell(p.x,p.y,p.r);ctx.fill();}else{ctx.fillRect(p.x-p.r,p.y-p.r,p.r*2,p.r*2);",
    )
    # S3: the selection's crosshair takes the cursor ink once a module sets it.
    # Until the reader has chosen a cell (no cursor ink yet), the story's
    # default cell gets no crosshair inside a quiet zone: in a column of
    # release rows it read as one more mark in the list, between a name and
    # its count. The cell's own mark still draws; once the reader chooses a
    # cell, the cursor is drawn wherever it is, as is the pointer's hover.
    # The whole crosshair is tested (its arms reach 13 px), not its centre
    # alone: centred just outside a zone, its arm crossed the line of text
    # the zone holds.
    replace(
        "for(const p of points)if((p.selected||p.hover)&&p.a>.04){ctx.strokeStyle=`rgba(${fg},.9)`",
        "for(const p of points)if((p.selected||p.hover)&&(p.lit??p.a)>.04){"
        "if(p.selected&&!p.hover&&!pulseInk?.cursor&&pulseInk?.quiet&&[-13,0,13].some(dx=>[-13,0,13].some(dy=>pulseInk.quiet(p.x+dx,p.y+dy))))continue;"
        "ctx.strokeStyle=`rgba(${p.selected&&pulseInk?.cursor||fg},.9)`",
    )
    # A mark the integration layer sinks under a word (hook H22) keeps the
    # alpha it had in `lit`: it can still be picked and still be marked.
    replace("if(p.a<.1)continue;const d=", "if((p.lit??p.a)<.1)continue;const d=")
    # S4: canvas labels are not drawn under a module's quiet zones, nor
    # across the field's marks where they stand as the chapter's chart
    # (__PULSE_ON_MARKS__, hook H22). A label is tested over its whole drawn
    # box, not at its anchor alone: one anchored just outside a zone would
    # otherwise print across the zone's words, its controls or its marks
    # (law 2), as the act-1 lattice title did over Origins' columns. The
    # width is measured in the label's own font and alignment and sampled
    # every 16 px or less, along its middle line and the top and foot of its
    # letters, so a zone narrower than the label, or one the label only
    # touches, is still found.
    # With those seams in place, a label is also not drawn across one the
    # same frame has already drawn (on a phone the field's provider names,
    # their counts and the benchmark labels fell on one another), nor
    # where the canvas would crop it: past an edge it read as a cut word.
    # The first drawn keeps its place. A label that goes with another one
    # (a provider's cell count under its name, a benchmark label's number
    # and rule) is drawn only with it (textShown), so no count or number
    # stands without what it counts or numbers. Without the seams the
    # canvas draws exactly as before.
    replace("hit=[],bounds=[];", "hit=[],bounds=[],taken=[],textShown=true;")
    replace("draws++;hit=[];ctx.clearRect(0,0,w,h);", "draws++;hit=[];taken=[];ctx.clearRect(0,0,w,h);")
    replace(
        "function text(s,x,y,rgb,alpha=.4,size=10,align='left'){",
        "function text(s,x,y,rgb,alpha=.4,size=10,align='left'){const quietAt=globalThis.__PULSE_INK__?.()?.quiet,onMarks=globalThis.__PULSE_ON_MARKS__;textShown=false;"
        "if(quietAt||onMarks){ctx.font=`${size}px ${globalThis.__PULSE_INK__?.()?.font||\"'SFMono-Regular',Consolas,monospace\"}`;"
        "const tw=ctx.measureText(String(s)).width,x0=align==='right'||align==='end'?x-tw:align==='center'?x-tw/2:x,n=Math.max(2,Math.ceil(tw/16)+1),hy=size*.45;"
        "for(let k=0;k<n;k++){const px=x0+tw*k/(n-1);for(let v=-1;v<2;v++)if(quietAt?.(px,y+v*hy)||onMarks?.(px,y+v*hy))return;}"
        "if(x0<2||x0+tw>w-2||y-hy<0||y+hy>h)return;"
        "const box=[x0-3,y-hy-1,x0+tw+3,y+hy+1];if(taken.some(b=>box[0]<b[2]&&box[2]>b[0]&&box[1]<b[3]&&box[3]>b[1]))return;taken.push(box);}"
        "textShown=true;",
    )
    replace(
        "text('['+String(i+1).padStart(2,'0')+']',x,y-17,rgb,a*.5,8,col===6?'right':'left');\n"
        "    text(item.label.length>24?item.label.slice(0,23)+'…':item.label,x,y,rgb,a,w<760?8:10,col===6?'right':'left');\n"
        "    line([x,y+10],[x+(col===6?-1:1)*48,y+10],rgb,.15);",
        "text(item.label.length>24?item.label.slice(0,23)+'…':item.label,x,y,rgb,a,w<760?8:10,col===6?'right':'left');\n"
        "    if(textShown){text('['+String(i+1).padStart(2,'0')+']',x,y-17,rgb,a*.5,8,col===6?'right':'left');\n"
        "    line([x,y+10],[x+(col===6?-1:1)*48,y+10],rgb,.15);}",
    )
    replace(
        "text(name.toUpperCase(),xx,yy+17,white,sel?.8:.45,w<760?7:9,'center');",
        "text(name.toUpperCase(),xx,yy+17,white,sel?.8:.45,w<760?7:9,'center');if(textShown)",
    )
    # S5: with the morph on, Origins' view switch morphs like a lens change, and
    # a scroll keeps the running morph: only its live target moves.
    replace(
        "if(b.dataset.originView){state.originView=b.dataset.originView;renderLandscape();invalidate();return;}",
        "if(b.dataset.originView){if(globalThis.__PULSE_MORPH__?.()&&latestLayout&&!reduced())lensTransition={frame:latestLayout,time:performance.now()};state.originView=b.dataset.originView;renderLandscape();invalidate();return;}",
    )
    replace(
        "window.addEventListener('scroll',()=>{lensTransition=null;invalidate();},{passive:true});",
        "window.addEventListener('scroll',()=>{if(!globalThis.__PULSE_MORPH__?.())lensTransition=null;invalidate();},{passive:true});",
    )
    # S6: the chapter handoff's travel (70 px) can be set by the motion module.
    replace(
        "panel.style.transform=`translateY(${(i===act?-q*70:i===act+1?(1-q)*70:0)*amp}px)`",
        "panel.style.transform=`translateY(${(i===act?-q:i===act+1?(1-q):0)*(globalThis.__PULSE_TRAVEL__??70)*amp}px)`",
    )
    # S7: a module may start the field's morph from a frame of its own.
    replace(
        "getFrame:()=>latestLayout,",
        "getFrame:()=>latestLayout,morphFrom:f=>{if(Array.isArray(f)&&f.length===index.data.observations.length&&latestLayout&&!reduced()){lensTransition={frame:f,time:performance.now()};invalidate();return true;}return false;},",
    )
    # S7b: where a chapter's marks rest, whatever part of it is on screen, so a
    # chapter entered near its end (scrolling back) is still laid out.
    replace("getFrame:()=>latestLayout,", "getFrame:()=>latestLayout,getRest:a=>layouts[a],")
    # S8: a successful start is recorded as pjInit; data-ready waits for the
    # load event, when integration.js and every module have run.
    replace(
        "startType(initial);document.body.dataset.ready='true';}catch(e){",
        "startType(initial);document.body.dataset.pjInit='true';}catch(e){",
    )
    # S9: the readiness gate. Before the story's markup is parsed, the body
    # takes its final classes and the dashboard's motion switch, and stays
    # hidden (pulse/11-boot.css) until the page is complete. If integration.js
    # never finishes, the gate lifts one task after load, and after 4 s at most.
    # H1 (core motion, spec §4.3) extends it: when motion is allowed, pj-boot
    # also holds the story and the field (pulse/90-motion.css) for the landing,
    # which pulse/motion.js lifts. The chrome is never held by it. Without the
    # loader (integration.js failed) it goes with the gate at load. A reader
    # who acts while the page is still held (a wheel, a key, a press) is noted
    # in data-pj-moved, even before the motion module runs, so the story is
    # then shown without the landing.
    # The 4 s fail-safe waits while the modules are still loading (the
    # loader's data-pj-modules="loading"): lifting then would show the
    # reference's own page (its masthead, its dates, its amber field) and
    # re-lay it out when the modules ran. It looks again every 250 ms and
    # gives up waiting 12 s after navigation, so a module that never loads
    # still cannot keep the page hidden. A document that itself arrives late
    # (a slow server, a busy device) would have used up most of those 12 s
    # before its modules were even asked for, so the wait lasts at least 8 s
    # from when this script runs; when it runs in the first 4 s, as it does
    # on any ordinary load, the 12 s still decide. Once every module has run
    # (the loader notes the time, __PULSE_MODULES_RAN__) it waits a second more
    # for load, the time a busy page can take between its last module and
    # its load event, and no longer: load held up by something else (an
    # asset that never finishes) still lifts at 4 s, onto the enhanced page.
    # Once the modules are ready it leaves pj-boot to the lift
    # (pulse/motion.js, with integration.js's own fail-safe 1.5 s after
    # "modules"): removing it between "modules" and the host's intro-lift
    # would lose the landing.
    replace(
        "<body>",
        """<body><script>(()=>{const b=document.body,d=document.documentElement;
const t0=performance.now();window.__PULSE_ENTRY__=location.hash;
b.classList.add('pulse-enhanced','cinematic','scene-architecture','pj-pending');
try{const h=parent!==window?parent.document.documentElement:null;
 if(h?h.dataset.motion==='reduced':localStorage.getItem('unibench-motion')==='reduced')d.dataset.motion='reduced';
 if(!matchMedia('(prefers-reduced-motion: reduce)').matches&&d.dataset.motion!=='reduced')b.classList.add('pj-boot');}catch(e){}
for(const t of['pointerdown','keydown','wheel','touchstart'])addEventListener(t,e=>{if(e.isTrusted&&b.classList.contains('pj-boot'))b.dataset.pjMoved='';},{capture:true,passive:true});
const lift=()=>b.classList.remove('pj-pending');
addEventListener('load',()=>setTimeout(()=>{lift();
 if(b.dataset.pjModules!=='ready')b.classList.remove('pj-boot');
 if(b.dataset.pjInit==='true'&&!b.dataset.ready){b.dataset.ready='true';
  if(parent!==window)parent.postMessage({type:'unibench:pulse-ready'},location.origin);}}),{once:true});
const safe=()=>{const m=b.dataset.pjModules,t=performance.now(),ran=window.__PULSE_MODULES_RAN__;
 if(m==='loading'&&(t<12e3||t-t0<8e3)&&!(ran>0&&t-ran>1e3))return setTimeout(safe,250);
 lift();if(m!=='ready')b.classList.remove('pj-boot');};
setTimeout(safe,4000);})();</script>""",
    )

    # Core motion hooks (spec §4.3, §4.7 and §7; owner: core-motion).
    # H1b: a seeded morph is also the frame the story reports at once, so the
    # landing's first painted field and __CONTINUUM__.getFrame() agree: both
    # are the marks leaving the "2,022" numeral, never the settled field. A
    # seed may name the time it must be complete by (`by`): it then starts on
    # the first frame the story draws, so that frame is always its first,
    # however late it comes, and still ends on time.
    replace("morphFrom:f=>{if(", "morphFrom:(f,by)=>{if(")
    replace(
        "lensTransition={frame:f,time:performance.now()};invalidate();return true;",
        "lensTransition={frame:f,time:by?null:performance.now(),by};latestLayout=f;invalidate();return true;",
    )
    # H13: the field's one morph verb (lens, Origins view, landing gather)
    # takes 600 ms instead of 850, inside the dashboard's settle budget, on
    # the clock it was started with (performance.now), so a frame that runs
    # late never shows the morph behind where it should be. Each frame reads
    # that clock once, when its draw begins: the work the draw does before it
    # reaches the field (styles, the panels, the type) varies from frame to
    # frame, and read after it, a busy frame would take a bigger step than
    # its own share of the time, so the marks would move in uneven leaps.
    replace("function draw(now){raf=0;", "function draw(now){const drawAt=performance.now();raf=0;")
    replace(
        "if(lensTransition){const t=reduced()?1:X.ease(X.clamp((now-lensTransition.time)/850));",
        "if(lensTransition){const lensNow=drawAt;if(lensTransition.time===null){lensTransition.time=lensNow;"
        "lensTransition.span=Math.max(1,Math.min(600,lensTransition.by-lensNow));}"
        "const t=reduced()?1:X.ease(X.clamp((lensNow-lensTransition.time)/(lensTransition.span||600)));",
    )
    # H14: with motion off the pointer's easing is off too. The parallax it
    # feeds is already off; the story still eased the pointer frame by frame
    # after every move, so a page at rest kept asking for frames.
    # H16 (spec open question 4, V11): the easing runs on time, not on frames.
    # The story moved the pointer 15% of the way per frame and kept drawing
    # until it arrived, so a slow device drew the whole field about 35 times
    # after every pointer move, however long each frame took: on this runner
    # the main thread stayed busy for 1.2 s after a pointer crossed the page
    # (0.1 s with the pointer at rest). Now each frame moves it as far as 15%
    # per 60th of a second would over the time the frame covers, so at 60 fps
    # nothing changes and a slower device settles as soon, in fewer frames. A
    # frame woken from rest counts as one 60th (pointerFrame is the time of a
    # frame that asked for the next one, else 0).
    replace("let pointer={x:0,y:0},targetPointer={x:0,y:0},", "let pointer={x:0,y:0},targetPointer={x:0,y:0},pointerFrame=0,")
    replace(
        "const dp=Math.hypot(targetPointer.x-pointer.x,targetPointer.y-pointer.y);pointer={x:X.lerp(pointer.x,targetPointer.x,.15),y:X.lerp(pointer.y,targetPointer.y,.15)};",
        "const dp=Math.hypot(targetPointer.x-pointer.x,targetPointer.y-pointer.y),"
        "follow=reduced()?1:1-Math.pow(.85,X.clamp((pointerFrame?now-pointerFrame:16.667)/16.667,0,15));"
        "pointer={x:X.lerp(pointer.x,targetPointer.x,follow),y:X.lerp(pointer.y,targetPointer.y,follow)};",
    )
    replace(
        "pointer});if(textPending||dp>.002||lensTransition||semanticPending)invalidate();",
        "pointer});pointerFrame=textPending||dp>.002||lensTransition||semanticPending?now:0;if(pointerFrame)invalidate();",
    )
    # H15: a kinetic heading is named from its lines, not from its rendered
    # text. The story names it at start-up, while the readiness gate still
    # hides the page, and hidden text renders as nothing (innerText was "").
    replace(
        "if(!head.hasAttribute('aria-label'))head.setAttribute('aria-label',head.innerText.replace(/\\n/g,' '));",
        "if(!head.hasAttribute('aria-label'))head.setAttribute('aria-label',[...head.querySelectorAll('[data-kinetic]')].map(line=>line.dataset.kinetic).join(' '));",
    )
    # H17: the story sizes each kinetic letter once at start-up and again
    # only 80 ms after a resize. A module that changes a kinetic heading's
    # type while the page is still held would leave the letters at their old
    # widths, spread or overlapping. The kit measures them again in the load
    # task, after every module has run and before anything is painted.
    replace("project:id=>world?.project(id),", "project:id=>world?.project(id),measure,measureType:sizeLetters,")
    # H19 (stillness, spec §4.5): the story types each chapter's headline in
    # letter by letter over 900 ms after every chapter change, and asks for
    # a frame of the whole field every frame until it is done. With Pulse's
    # stillness on (pulse/motion.js opts in), no letter moves, so the reveal
    # is complete at once and a chapter at rest stops asking for frames: the
    # page is free again right after an arrival.
    replace(
        "reveal=enabled?X.clamp((now-h.start)/900):1",
        "reveal=enabled&&!globalThis.__PULSE_STILL_TYPE__?X.clamp((now-h.start)/900):1",
    )
    # H20 (the lift, spec §4.3): the chapter the story opens at is noted the
    # moment the story starts, before the integration layer or any module has
    # run. A chapter change made after that and before the lift (the reader,
    # a guide, a host, go(k)) is then a move first however early it comes, so
    # the story is shown at once with no landing (pulse/motion.js).
    replace(
        "const initial=state.act;go(initial,0,false);",
        "const initial=state.act;globalThis.__PULSE_ENTRY_ACT__=initial;go(initial,0,false);",
    )
    # H18 (Origins on phones): below 760 px the report columns stood on a
    # baseline at 70.2% of the height, at 60% of their natural height, so on
    # a short phone the tallest (03, 04) rose under the chapter's deck
    # paragraph: text over marks (law 2). They keep that baseline and the
    # 60% where there is room; where there is not, every column scales alike
    # so the tallest column's top (36.8% of the height at full size) stays
    # below the deck. The deck's foot is measured by the integration layer
    # (__PULSE_ORIGINS_TOP__, px, with its gap) whenever the chapter lays
    # out; 396 px is the foot on a 320-412 px phone today. Where Origins has
    # let the deck give way (a phone held sideways) the title's foot is
    # measured instead, and where the title has given way too (568 x 320)
    # the folio row's, so the columns fill the room that is really there.
    # Heights stay in proportion to each report's cells, down to 5% on the
    # shortest phones, where the columns become a low band rather than run
    # under the text.
    # The landscape view is unchanged.
    replace(
        "if(act===1&&state.originView!=='landscape')y=lerpNumber(h*.66,y,.6);",
        "if(act===1&&state.originView!=='landscape'){const top=globalThis.__PULSE_ORIGINS_TOP__||396,fit=Math.min(.6,Math.max(.05,(h*.702-top)/(h*.368)));y=h*.702+(y-h*.73)*fit;}",
    )
    # H21 (the chapter rail's lane, law 2): while the rail shows (from 761
    # px), Origins' report columns and Absence's two fields are laid out in
    # the lane right of it, by one linear map per layout that keeps its right
    # end (the integration layer measures the rail; __PULSE_LANES__). It is
    # applied to the layouts before a frame is assembled, so a chapter
    # handoff morphs into and out of the lane, and getFrame() is the lane's.
    # The same seam fits the two charts into the height they have where the
    # story's own place fails (short screens at a desktop width): one linear
    # map in y per layout, measured by the integration layer (law 2, §1.7).
    # On a phone held sideways act 2's two fields stand beside the title,
    # one map in x and one in y for both. Where the story's places clear
    # the chapter's text, every layout passes through unchanged.
    replace(
        "if(state.originView==='landscape'){sceneLayouts=[...layouts];sceneLayouts[1]=landscapeLayout;}let frame=X.assembleFrame(",
        "if(state.originView==='landscape'){sceneLayouts=[...layouts];sceneLayouts[1]=landscapeLayout;}"
        "sceneLayouts=globalThis.__PULSE_LANES__?.(sceneLayouts,state.originView==='landscape')||sceneLayouts;let frame=X.assembleFrame(",
    )
    # H22 (law 2, the field's marks as a chart): where the marks stand as
    # the chapter's chart (Origins' report columns or its landscape,
    # Absence's two fields), the frame they fill is evidence like the
    # chapter's text. Each frame the field draws is handed to the
    # integration layer (__PULSE_MARKS_DRAWN__), which keeps those frames.
    # The story's canvas labels (S4) are not drawn inside them, and the
    # act-1 coverage lattice, a second chart (report × provider) that the
    # story laid across the columns with its title and row numbers, is not
    # drawn where it would cross one. It is drawn whole or not at all: a
    # lattice glyph left out would read as a gap, and a gap there means
    # "uncaptured". While Absence's scrolling region is scrolled over act
    # 2's fitted fields (short screens at a desktop width), the same seam
    # lowers those marks' drawn alpha to nothing (the fields give way to the
    # region's text, law 2); the frame the modules read is unchanged.
    replace(
        "return {x,y,a:a*depth,r,index:i,id:o.id,selected,hover,missing:o.value===null,z:p.z};\n  });",
        "return {x,y,a:a*depth,r,index:i,id:o.id,selected,hover,missing:o.value===null,z:p.z};\n  });"
        "globalThis.__PULSE_MARKS_DRAWN__?.(points,state);",
    )
    replace(
        "if(s.layers.lattice&&s.act===1){",
        "if(s.layers.lattice&&s.act===1&&!globalThis.__PULSE_ON_MARKS__?.(w*.06,h*.42-36,w*.92,h*.74+30)){",
    )
    # H23 (Absence): the story framed its two act-2 fields with corner
    # brackets and drew a share line under them, in one desktop layout's
    # places. The fields are honeycombs with their own names, and the page's
    # split above them carries the shares, so neither is drawn.
    replace(
        "bracket(w*.045,h*.52,w*.57,h*.29,rgb,.25);bracket(w*.675,h*.52,w*.275,h*.29,amber,.4);\n"
        "   const y=h*.815;line([w*.05,y],[w*.95,y],rgb,.13);\n"
        "   const share=index.numeric.length/index.data.observations.length;\n"
        "   line([w*.05,y],[w*.05+w*.9*share*progress,y],rgb,.55,3);\n"
        "   line([w*.05+w*.9*share,y],[w*.95,y],amber,.55,3);\n"
        "   text('[+] VALUE RECORDED',w*.05,y+18,rgb,.7,8);text('[?] ORIGINAL LABEL ONLY',w*.95,y+18,amber,.7,8,'right');",
        "",
    )
    # Layers says so in the lattice's own row, as a fact about this story,
    # so its switch is not taken for a broken one. Origins' columns and
    # landscape fill the band the lattice needs at every size (a free band
    # above or below them is under 80 px even at 1920 x 1080, too little for
    # 18 rows), and the twelve layers are pinned (pulse-buttons), so the row
    # stays: its switch still keeps the reader's choice for the session.
    replace(
        "meaning:'One intersection per report × recorded provider. Size encodes captured-cell count; gaps mean uncaptured.'",
        "meaning:'One intersection per report × recorded provider. Size encodes captured-cell count; gaps mean uncaptured. "
        "Not drawn in this story: Origins’ report columns and coverage landscape fill the band it needs.'",
    )
    # H11: Absence draws its two unit fields at the same pitch and depth, so
    # each field's area is its count (1,664 against 358). The missing field
    # used a 15×14 px pitch against the numeric field's 16×7 px, which made
    # it look 1.7× bigger than it is. Both fields now start on the same row.
    replace(
        "x=.69+(k%22)*.0105;y=.56+Math.floor(k/22)*.015;z=.06;",
        "x=.69+(k%22)*.011;y=.54+Math.floor(k/22)*.008;z=0;",
    )
    # H25: scrolling writes only what changed. On every frame the story wrote
    # each letter of two headlines again, the state of all eight panels, seven
    # values on <html> that nothing below <body> reads (90-motion.css sets
    # them at rest there) and the drift of cards that no longer drift. Each
    # write threw away the page's computed style, so one scroll frame cost
    # 28 to 57 ms of style work. The place in the story now goes to the
    # three elements that draw it: --progress to the scrubber, and to the
    # masthead and the chapter index a value their children do not inherit
    # (--pj-place, 20-chrome.css), or each step would restyle all of them.
    # The lines move in whole steps (2 px along the masthead), so most scroll
    # frames write nothing at all.
    replace(
        r"let g=h.text[i];c.textContent=g===' '?'\u00a0':g;",
        r"const g=h.text[i]===' '?'\u00a0':h.text[i];if(c.textContent!==g)c.textContent=g;if(globalThis.__PULSE_STILL_TYPE__)return;",
    )
    replace(
        "word.classList.toggle('lit',light);word.style.transform=",
        "word.classList.toggle('lit',light);if(!globalThis.__PULSE_STILL_TYPE__)word.style.transform=",
    )
    replace(
        "function draw(now){const drawAt=performance.now();",
        "const put=(e,k,v)=>{if(e[k]!==v)e[k]=v;},placed=$$('.masthead,.side-index,#story-scrub'),lines=new Map();\n"
        "function draw(now){const drawAt=performance.now();",
    )
    replace(
        "document.body.dataset.tone=active===2||active===4?'paper':'ink';document.body.dataset.act=active;",
        "put(document.body.dataset,'tone',active===2||active===4?'paper':'ink');put(document.body.dataset,'act',String(active));",
    )
    replace(
        "$('#progress-label').textContent=Math.round(progress*100)+'%';document.documentElement.style.setProperty('--progress',progress);",
        "put($('#progress-label'),'textContent',Math.round(progress*100)+'%');for(const e of placed){const n=e.id||e.matches('.side-index')?256:innerWidth>>1,v=(Math.round(progress*n)/n).toFixed(4);if(lines.get(e)!==v){lines.set(e,v);e.style.setProperty(e.id?'--progress':'--pj-place',v);}}",
    )
    replace(
        "panel.style.opacity=a;panel.classList.toggle('active',i===active);panel.inert=i!==active;panel.setAttribute('aria-hidden',String(i!==active));",
        "put(panel.style,'opacity',String(+a.toFixed(4)));panel.classList.toggle('active',i===active);put(panel,'inert',i!==active);put(panel,'ariaHidden',String(i!==active));",
    )
    start, end = " document.documentElement.style.setProperty('--draw',", " const textPending=textFrame("
    replace(html[html.index(start):html.index(end)], "")
    replace(
        "if(label)label.textContent=String(activeLayer+1).padStart(2,'0')+' / '+L.LAYERS[activeLayer].name.toUpperCase();\n"
        " document.documentElement.style.setProperty('--lab-pulse',pulseValue);document.documentElement.style.setProperty('--lab-scroll',frame.local);",
        "if(label){const said=String(activeLayer+1).padStart(2,'0')+' / '+L.LAYERS[activeLayer].name.toUpperCase();if(label.textContent!==said)label.textContent=said;}\n ",
    )
    # H24: while the page plays scroll scenes the field is always exactly one
    # chapter's arrangement: the scene between two chapters is what carries
    # the marks from one to the next (pulse/scenes.js returns `field`). The
    # story's own morph crossed the words with half-made columns.
    replace("X.assembleFrame(sceneLayouts,position,reduced())", "X.assembleFrame(sceneLayouts,position.field||position,reduced())")
    replace(
        "act,tone:document.body.dataset.tone,hover,pointer,reduced:reduced(),phase:act+local});",
        "act:position.field?.act??act,tone:document.body.dataset.tone,hover,pointer,reduced:reduced(),phase:position.field?.act??act+local});",
    )
    # No square grid behind the field. A mark large enough to have a shape is
    # a cell of the honeycomb; honeycell()'s r is half the cell's height.
    replace(
        "  // Orientation grid and report-group contours, not additional data marks.\n"
        "  ctx.strokeStyle=`rgba(${fg},.048)`;const step=w<760?58:92,shift=(state.phase*34)%step;\n"
        "  for(let x=-step;x<w+step;x+=step){ctx.beginPath();ctx.moveTo(x+shift,87);ctx.lineTo(x+shift,h-67);ctx.stroke();}"
        "for(let y=87;y<h-67;y+=step){ctx.beginPath();ctx.moveTo(35,y);ctx.lineTo(w-35,y);ctx.stroke();}\n",
        "  // Report-group contours, not additional data marks.\n",
    )
    # H25: chapter 00 is one picture (pulse/galaxy.js) with nothing behind it:
    # no contours, no spokes and no small words or diamonds from the background
    # layers. The marks stay the story's own (it finds the one under the
    # pointer, morphs them and hands them to the scenes); only their painting
    # is the module's, and without the module the story paints them itself.
    contours = re.search(r"  if\(act===0\|\|act===7\)\{ctx\.strokeStyle=.*\n", html).group(0)
    replace(contours, "")
    replace("  // Report-group contours, not additional data marks.\n", "")
    replace(
        "});globalThis.__PULSE_MARKS_DRAWN__?.(points,state);\n  if(gl&&!ascii){",
        "});globalThis.__PULSE_MARKS_DRAWN__?.(points,state);\n"
        "  if(!ascii&&globalThis.__PULSE_PAINT__?.(ctx,points,state))gpuHost.style.display='none';else if(gl&&!ascii){",
    )
    replace("if(s.layers.vocabulary&&s.act===0){", "if(s.layers.vocabulary&&s.act===0&&!globalThis.__PULSE_PAINT__){")
    replace("if(s.layers.providers&&s.act===0){", "if(s.layers.providers&&s.act===0&&!globalThis.__PULSE_PAINT__){")
    replace("for(const p of points)if((p.selected||p.hover)&&", "for(const p of points)if((p.selected&&(state.act||!globalThis.__PULSE_PAINT__||pulseInk?.cursor)||p.hover)&&")
    replace("s.layers.frontier&&(s.act===0||s.act===7)", "s.layers.frontier&&(s.act===0&&!globalThis.__PULSE_PAINT__||s.act===7)")
    replace("s.layers.contextHorizon&&(s.act===0||s.act===4)", "s.layers.contextHorizon&&(s.act===0&&!globalThis.__PULSE_PAINT__||s.act===4)")
    replace("Repeated labels are not extra observations.", "Repeated labels are not extra observations. Not drawn in this story: the galaxy of chapter 00 fills the ground it needs.")
    replace("Recorded provider identities and their cell counts. Position is schematic, not performance.", "Recorded provider identities and their cell counts. Position is schematic, not performance. Not drawn in this story: chapter 00 lights a provider\u2019s own cells instead.")
    replace(
        " function draw(layout,state){if(disposed)return;",
        " // One cell of the honeycomb, lying on a side; r is half its height.\n"
        " function honeycell(x,y,r){const a=r*1.1547,b=a/2;ctx.beginPath();ctx.moveTo(x+a,y);ctx.lineTo(x+b,y+r);"
        "ctx.lineTo(x-b,y+r);ctx.lineTo(x-a,y);ctx.lineTo(x-b,y-r);ctx.lineTo(x+b,y-r);ctx.closePath();}\n"
        " function draw(layout,state){if(disposed)return;",
    )
    # H12: the no-script source index is written from the snapshot, so it
    # names every report and its cells (the reference listed 17 reports and
    # 1,812 cells, before the 18th report was captured).
    snapshot = json.loads(
        re.search(r'<script type="application/json" id="snapshot-data">(.*?)</script>', html, re.DOTALL).group(1)
    )
    cells = {}
    for row in snapshot["observations"]:
        cells[row["sourceId"]] = cells.get(row["sourceId"], 0) + 1
    items = "".join(
        f"<li>{escape(source['name'], quote=False)}: {cells.get(source['id'], 0):,} original "
        f"{'cell' if cells.get(source['id'], 0) == 1 else 'cells'}.</li>"
        for source in snapshot["sources"]
    )
    start, end = "<h2>Original source index</h2><ul>", "</ul></div></noscript>"
    replace(html[html.index(start):html.index(end) + len(end)], f"{start}{items}{end}")
    # H26: the opening says what the picture is, counted from the snapshot.
    replace(
        "<p data-words>Benchmarks. Context. Decisions.<br>One connected intelligence field.</p>",
        f"<p data-words>{len(snapshot['observations']):,} AI test results from {len(snapshot['sources'])} public reports.<br>"
        "Follow one from its source to a decision.</p>",
    )
    return html
