import{a as e,c as t,i as n,l as r,n as i,o as a,r as o,s,t as c,u as l}from"./index-Febj8yGB.js";function u(e){return e.normalize(`NFKD`).replace(/[\u0300-\u036f]/g,``).toLowerCase().replace(/['’]/g,``).replace(/[^a-z0-9]+/g,`-`).replace(/^-+|-+$/g,``)}function d(e){let t=e?.properties;return{original:t?.id??``,name:t?.name??``,id:t?.id??``,category:t?.category??``,source:``,osm:t?.osm??``,confirmed:!1,pin:e?.geometry.coordinates??null}}function f(e,t){try{let n=JSON.parse(e);return!n||![`original`,`name`,`id`,`category`,`source`,`osm`].every(e=>typeof n[e]==`string`)||typeof n.confirmed!=`boolean`||n.original&&!t.some(e=>e.properties.id===n.original)||n.pin!==null&&!(Array.isArray(n.pin)&&n.pin.length===2&&n.pin.every(Number.isFinite)&&Math.abs(n.pin[0])<=180&&Math.abs(n.pin[1])<=90)?null:n}catch{return null}}function p(e,t){if(!e.pin)return[];let[n,r]=e.pin,i=111320,a=i*Math.cos(r*Math.PI/180);return t.filter(t=>{let[o,s]=t.geometry.coordinates;return t.properties.id!==e.original&&Math.hypot((o-n)*a,(s-r)*i)<=100})}function m(l,u){let d={},f=u.find(e=>e.properties.id===l.original),m=u.filter(e=>e!==f),h=f?.properties.id??l.id.trim(),g=l.name.trim(),_=l.osm.trim(),{category:v,pin:y,source:b}=l;if(l.original&&!f&&(d.original=`This place is no longer on the map. Choose another place.`),y?r(y)||(d.pin=`Move the pin inside the IIT Roorkee campus.`):d.pin=`Tap the map or use its centre to place the pin.`,g?p(l,m).some(({properties:t})=>[t.name,...t.aliases??[]].some(t=>e(t)===e(g)))&&(d.name=`A place with this name is nearby. Select it above to make a correction.`):d.name=`Enter the name on the building or sign.`,c.test(h)?m.some(e=>e.properties.id===h)&&(d.id=`This ID is taken. Choose another or correct the existing place.`):d.id=`Use lowercase letters, numbers and single hyphens, like central-library.`,t(v)||(d.category=`Choose the kind of place.`),b!==`visit`&&b!==`osm`&&(d.source=`Choose how you know this place.`),(_||b===`osm`)&&!i.test(_)?d.osm=`Enter the type and number from OpenStreetMap, like way/289730185.`:_&&m.some(e=>e.properties.osm===_)&&(d.osm=`That OpenStreetMap feature is already on the map. Select it above to correct it.`),l.confirmed||(d.confirmed=`Please confirm the source before continuing.`),Object.keys(d).length||!y||!t(v))return{errors:d};let x={type:`Feature`,properties:{...f?.properties,id:h,name:g,category:v,osm:_||void 0},geometry:{type:`Point`,coordinates:y}},S={type:`FeatureCollection`,features:[...m,x]},[C]=n(S);if(C)return{errors:{original:C}};let w=o(S),T=w.split(`
`).slice(1,-2),E=T.map(e=>JSON.parse(e.replace(/,$/,``)).properties.id),D=E.indexOf(h),O=T[D],k=`Replace the line for “${h}”.`;f||(E[D+1]?k=`Insert before the line for “${E[D+1]}”.`:D===0?k=`Insert inside the empty features list.`:(k=`Replace the last place (“${E[D-1]}”) with both lines.`,O=T[D-1]+`
`+O));let A=f&&f.geometry.coordinates.some((e,t)=>e!==y[t]),j=f?`Correct ${f.properties.name}`:`Add ${g}`,M=[f?`Correction for ${f.properties.name} (${h})`:`Missing place`,`Name: ${g}`,`Category: ${s[v].label}`,`Latitude: ${y[1].toFixed(6)}, longitude: ${y[0].toFixed(6)}`,`Source: ${b===`visit`?`Personal visit`:`OpenStreetMap`}`,a(_)].filter(Boolean).join(`
`),N=`https://github.com/IMGIITRoorkee/mergefest-naksha/issues/new?${new URLSearchParams({template:`place.yml`,title:j,place:f?.properties.name??g,problem:f?A?`It's in the wrong spot`:`Its name or category is wrong`:`It's missing`,details:M})}`;return{errors:d,result:{file:w,snippet:O,instruction:k,details:M,url:N}}}var h=`<header>
  <h2>Add a place</h2>
  <button type="button" id="toggle-sheet" aria-expanded="true" aria-controls="editor-content">Hide form</button>
  <button type="button" id="close-editor" aria-label="Close editor">×</button>
</header>
<div id="editor-content">
  <form novalidate>
    <label>What would you like to do?
      <select id="original"><option value="">Add a new place</option><optgroup label="Correct an existing place"></optgroup></select>
    </label>
    <section class="pin-card">
      <strong id="position" aria-live="polite">Tap the map to drop a pin</strong>
      <p id="pin-help">Drag the pin or focus the button below and use arrow keys. Hold Shift for smaller steps.</p>
      <button id="pin" type="button" aria-describedby="pin-help">Use map centre</button>
      <p id="nearby"></p>
    </section>
    <label>Place name
      <input id="name" autocomplete="off" placeholder="As written on the sign" />
    </label>
    <label>Category
      <select id="category"><option value="">Choose a category</option></select>
    </label>
    <label>Place ID
      <input id="id" autocapitalize="none" spellcheck="false" placeholder="Generated from the name" />
    </label>
    <label>Source
      <select id="source">
        <option value="">Choose a source</option>
        <option value="visit">I visited this place</option>
        <option value="osm">OpenStreetMap</option>
      </select>
    </label>
    <label id="osm-field">OpenStreetMap reference
      <input id="osm" autocapitalize="none" spellcheck="false" placeholder="e.g. way/289730185" />
    </label>
    <p>Only include public places. Other maps such as Google Maps don’t allow us to reuse their data.</p>
    <label class="confirmation"><input id="confirmed" type="checkbox" />I used only my visit or OpenStreetMap.</label>
    <button class="primary" type="submit">Review place</button>
  </form>
  <section id="review" hidden>
    <h3 tabindex="-1">Review your place</h3>
    <p id="details"></p>
    <button id="edit">Edit details</button>
    <h3>Send a request</h3>
    <p>Review the filled-in form on GitHub before submitting, or copy the request to share with a contributor.</p>
    <a class="primary" target="_blank" rel="noopener noreferrer">Suggest a place ↗</a>
    <button id="copy-request">Copy request</button>
    <h3>Use your fork</h3>
    <p>In <code>data/places.geojson</code></p>
    <p id="instruction"></p>
    <button id="copy-entry">Copy GeoJSON</button>
    <button id="download">Download places.geojson</button>
    <textarea hidden readonly aria-label="Select and copy this text"></textarea>
    <p role="status"></p>
  </section>
  <footer>
    <span id="saved" role="status"></span>
    <button id="discard">Discard draft</button>
  </footer>
</div>
`,g=`naksha.place-draft.v1`;function _(e,t,n){let r=document.createElement(`aside`);r.id=`place-editor`,r.setAttribute(`aria-label`,`Place editor`),r.innerHTML=h,document.body.append(r),e.resize();let i=e=>r.querySelector(e),a=i(`form`),o=i(`#review`),c=i(`#saved`),_=i(`#original`),v=i(`#name`),y=i(`#id`),b=i(`#category`),x=i(`#source`),S=i(`#osm`),C=i(`#confirmed`),w=i(`#pin`),T=i(`#toggle-sheet`),E=new l({draggable:!0,color:`#cf4626`}),D=null,O=!0;for(let{properties:e}of t)i(`optgroup`).append(new Option(e.name,e.id));for(let[e,t]of Object.entries(s))b.add(new Option(t.label,e));function k(){return{original:_.value,name:v.value,id:y.value,category:b.value,source:x.value,osm:S.value,confirmed:C.checked,pin:D}}function A(e=!1){try{e?localStorage.removeItem(g):localStorage.setItem(g,JSON.stringify(k())),c.textContent=e?`Draft discarded`:`Saved on this device`}catch{c.textContent=`Storage unavailable. Keep this tab open.`}}function j(e){for(let t of[_,w,v,b,y,x,S,C]){let n=e[t.id],i=`error-`+t.id;if(r.querySelector(`#`+i)?.remove(),t.removeAttribute(`aria-invalid`),t.removeAttribute(`aria-errormessage`),n){let e=document.createElement(`span`);e.className=`field-error`,e.id=i,e.textContent=n,t.setAttribute(`aria-invalid`,`true`),t.setAttribute(`aria-errormessage`,i),(t.closest(`label`)??t).after(e)}}}function M(t){r.classList.toggle(`collapsed`,!t),T.setAttribute(`aria-expanded`,String(t)),T.textContent=t?`Hide form`:`Show form`,e.resize(),D&&t&&e.setCenter(D)}T.onclick=()=>M(r.classList.contains(`collapsed`));function N(){o.hidden=!0,a.hidden=!1,E.setDraggable(!0),i(`#editor-content`).scrollTop=0}function P(n){D=n,D?(E.setLngLat(D),E.getElement().isConnected||E.addTo(e)):E.remove(),i(`#position`).textContent=D?`${D[1].toFixed(6)}° N, ${D[0].toFixed(6)}° E`:`Tap the map to drop a pin`;let r=p(k(),t);i(`#nearby`).textContent=r.length?`Within 100 m: `+r.map(e=>e.properties.name).join(`, `):``}function F(t){N(),j({}),_.value=t.original,i(`h2`).textContent=t.original?`Correct a place`:`Add a place`,v.value=t.name,y.value=t.id,y.readOnly=!!t.original,O=!t.original&&t.id===u(t.name),b.value=t.category,x.value=t.source,S.value=t.osm,i(`#osm-field`).hidden=x.value!==`osm`&&!S.value,C.checked=t.confirmed,P(t.pin),D&&e.jumpTo({center:D,zoom:Math.max(e.getZoom(),17)})}function I(){r.querySelector(`[aria-invalid]`)&&j(m(k(),t).errors),A()}a.oninput=e=>{e.target===_?F(d(t.find(e=>e.properties.id===_.value))):e.target===v&&O?y.value=u(v.value):e.target===y?O=!y.value||y.value===u(v.value):e.target===x&&(C.checked=!1,i(`#osm-field`).hidden=x.value!==`osm`&&!S.value),I()};function L(e){P(e),I()}function R(e){!a.hidden&&!E.getElement().contains(e.originalEvent.target)&&L(e.lngLat.toArray())}e.on(`click`,R),E.on(`dragend`,()=>L(E.getLngLat().toArray())),w.onclick=()=>L(e.getCenter().toArray()),w.onkeydown=t=>{let n={ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,1],ArrowDown:[0,-1]}[t.key];if(!n)return;t.preventDefault();let[r,i]=D??e.getCenter().toArray(),a=(t.shiftKey?.5:5)/111320;L([r+n[0]*a/Math.cos(i*Math.PI/180),i+n[1]*a]),D&&!e.getBounds().contains(D)&&e.setCenter(D)};let z=i(`textarea`),B=i(`#review [role=status]`);async function V(e){try{await navigator.clipboard.writeText(e),z.hidden=!0,B.textContent=`Copied to clipboard.`}catch{z.value=e,z.hidden=!1,z.select(),B.textContent=`Copy the selected text manually.`}}a.onsubmit=n=>{n.preventDefault();let{errors:r,result:s}=m(k(),t);j(r),s?(a.hidden=!0,o.hidden=!1,E.setDraggable(!1),D&&e.setCenter(D),i(`#details`).textContent=s.details,i(`#instruction`).textContent=s.instruction,i(`a`).href=s.url,i(`#copy-entry`).onclick=()=>V(s.snippet),i(`#copy-request`).onclick=()=>V(s.details),i(`#download`).onclick=()=>{let e=document.createElement(`a`);e.href=URL.createObjectURL(new Blob([s.file],{type:`application/geo+json`})),e.download=`places.geojson`,e.click(),setTimeout(()=>URL.revokeObjectURL(e.href),1e3)},B.textContent=``,z.hidden=!0,i(`#editor-content`).scrollTop=0,i(`h3`).focus()):i(`[aria-invalid]`).focus()},i(`#edit`).onclick=()=>{N(),v.focus()},i(`#discard`).onclick=()=>{F(d()),A(!0),_.focus()};function H(){document.removeEventListener(`keydown`,U),e.off(`click`,R),E.remove(),r.remove(),e.resize(),n()}function U(e){e.key===`Escape`&&H()}i(`#close-editor`).onclick=H,document.addEventListener(`keydown`,U);let W=null;try{W=f(localStorage.getItem(g)??`null`,t),W&&(c.textContent=`Draft restored`)}catch{c.textContent=`Storage unavailable. Keep this tab open.`}F(W??d()),_.focus()}export{_ as openPlaceEditor};