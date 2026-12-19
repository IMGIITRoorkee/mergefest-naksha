import{t as e}from"./map-app-BovweYZf.js";import{M as t,N as n,b as r,c as i,d as a,f as o,l as s,p as c,s as l,y as u}from"./index-Doju4Ysx.js";function d(e){let t=e?.properties;return{original:t?.id??``,name:t?.name??``,id:t?.id??``,category:t?.category??``,source:``,osm:t?.osm??``,confirmed:!1,pin:e?.geometry.coordinates??null}}function f(e,t){try{return p(JSON.parse(e),t)}catch{return null}}function p(e,t){return!e||![`original`,`name`,`id`,`category`,`source`,`osm`].every(t=>typeof e[t]==`string`)||typeof e.confirmed!=`boolean`||e.original&&!t.some(t=>t.properties.id===e.original)||e.pin!==null&&!(Array.isArray(e.pin)&&e.pin.length===2&&e.pin.every(Number.isFinite)&&Math.abs(e.pin[0])<=180&&Math.abs(e.pin[1])<=90)?null:e}var m=`naksha.place-draft.v2`,h=`naksha.place-draft.v1`;function g(e,t=()=>localStorage){let n=new Map,r=!0,i;function a(){if(i)try{i.setItem(m,JSON.stringify([...n.values()])),r=!0}catch{r=!1}}try{let o=t(),s=o.getItem(m),c=s===null?f(o.getItem(h)??`null`,e):null;if(i=o,c)n.set(c.original,c),a(),r&&o.removeItem(h);else if(s){let t=JSON.parse(s);if(Array.isArray(t))for(let r of t){let t=p(r,e);t&&n.set(t.original,t)}}}catch{r=!1}return{get available(){return r},get latest(){return[...n.values()].at(-1)},get(e){return n.get(e)},save(e){n.delete(e.original),n.set(e.original,e),a()},discard(e){n.delete(e)&&a()}}}function _(e,t){if(!e.pin)return[];let[n,r]=e.pin,i=111320,a=i*Math.cos(r*Math.PI/180);return t.filter(t=>{let[o,s]=t.geometry.coordinates;return t.properties.id!==e.original&&Math.hypot((o-n)*a,(s-r)*i)<=100})}function v(e,a){let d={},f=a.find(t=>t.properties.id===e.original),p=a.filter(e=>e!==f),m=f?.properties.id??e.id.trim(),h=e.name.trim(),g=e.osm.trim(),{category:v,pin:y,source:b}=e;if(e.original&&!f&&(d.original=`This place is no longer on the map. Choose another place.`),y?u(y)||(d.pin=`Move the pin inside the IIT Roorkee campus.`):d.pin=`Tap the map or use its centre to place the pin.`,h?_(e,p).some(({properties:e})=>[e.name,...e.aliases??[]].some(e=>c(e)===c(h)))&&(d.name=`A place with this name is nearby. Select it above to make a correction.`):d.name=`Enter the name on the building or sign.`,l.test(m)?p.some(e=>e.properties.id===m)&&(d.id=`This ID is taken. Choose another or correct the existing place.`):d.id=`Use lowercase letters, numbers and single hyphens, like central-library.`,n(v)||(d.category=`Choose the kind of place.`),b!==`visit`&&b!==`osm`&&(d.source=`Choose how you know this place.`),(g||b===`osm`)&&!i.test(g)?d.osm=`Enter the type and number from OpenStreetMap, like way/289730185.`:g&&p.some(e=>e.properties.osm===g)&&(d.osm=`That OpenStreetMap feature is already on the map. Select it above to correct it.`),e.confirmed||(d.confirmed=`Please confirm the source before continuing.`),Object.keys(d).length||!y||!n(v))return{errors:d};let x={type:`Feature`,properties:{...f?.properties,id:m,name:h,category:v,osm:g||void 0},geometry:{type:`Point`,coordinates:y}},S={type:`FeatureCollection`,features:[...p,x]},[C]=o(S);if(C)return{errors:{original:C}};let w=s(S),T=w.split(`
`).slice(1,-2),E=T.map(e=>JSON.parse(e.replace(/,$/,``)).properties.id),D=E.indexOf(m),O=T[D],k=`Replace the line for “${m}”.`;f||(E[D+1]?k=`Insert before the line for “${E[D+1]}”.`:D===0?k=`Insert inside the empty features list.`:(k=`Replace the last place (“${E[D-1]}”) with both lines.`,O=T[D-1]+`
`+O));let A=f&&f.geometry.coordinates.some((e,t)=>e!==y[t]),j=f?`Correct ${f.properties.name}`:`Add ${h}`,M=[f?`Correction for ${f.properties.name} (${m})`:`Missing place`,`Name: ${h}`,`Category: ${t[v].label}`,`Latitude: ${y[1].toFixed(6)}, longitude: ${y[0].toFixed(6)}`,`Source: ${b===`visit`?`Personal visit`:`OpenStreetMap`}`,r(g)].filter(Boolean).join(`
`),N=`https://github.com/IMGIITRoorkee/mergefest-naksha/issues/new?${new URLSearchParams({template:`place.yml`,title:j,place:f?.properties.name??h,problem:f?A?`It's in the wrong spot`:`Its name or category is wrong`:`It's missing`,details:M})}`;return{errors:d,result:{file:w,snippet:O,instruction:k,details:M,url:N}}}var y=`<header>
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
`;function b(n,r,i){let o=document.createElement(`aside`);o.id=`place-editor`,o.setAttribute(`aria-label`,`Place editor`),o.innerHTML=y,document.body.append(o),n.resize();let s=e=>o.querySelector(e),c=s(`form`),l=s(`#review`),u=s(`#saved`),f=s(`#original`),p=s(`#name`),m=s(`#id`),h=s(`#category`),b=s(`#source`),x=s(`#osm`),S=s(`#confirmed`),C=s(`#pin`),w=s(`#toggle-sheet`),T=new e({draggable:!0,color:`#cf4626`}),E=null,D=!0;for(let{properties:e}of r)s(`optgroup`).append(new Option(e.name,e.id));for(let[e,n]of Object.entries(t))h.add(new Option(n.label,e));function O(){return{original:f.value,name:p.value,id:m.value,category:h.value,source:b.value,osm:x.value,confirmed:S.checked,pin:E}}let k=g(r);function A(e){u.textContent=k.available?e:`Storage unavailable. Keep this editor open.`}function j(e){let t=k.get(e);I(t??d(r.find(t=>t.properties.id===e))),A(t?`Draft restored`:``)}function M(e){for(let t of[f,C,p,h,m,b,x,S]){let n=e[t.id],r=`error-`+t.id;if(o.querySelector(`#`+r)?.remove(),t.removeAttribute(`aria-invalid`),t.removeAttribute(`aria-errormessage`),n){let e=document.createElement(`span`);e.className=`field-error`,e.id=r,e.textContent=n,t.setAttribute(`aria-invalid`,`true`),t.setAttribute(`aria-errormessage`,r),(t.closest(`label`)??t).after(e)}}}function N(e){o.classList.toggle(`collapsed`,!e),w.setAttribute(`aria-expanded`,String(e)),w.textContent=e?`Hide form`:`Show form`,n.resize(),E&&e&&n.setCenter(E)}w.onclick=()=>N(o.classList.contains(`collapsed`));function P(){l.hidden=!0,c.hidden=!1,T.setDraggable(!0),s(`#editor-content`).scrollTop=0}function F(e){E=e,E?(T.setLngLat(E),T.getElement().isConnected||T.addTo(n)):T.remove(),s(`#position`).textContent=E?`${E[1].toFixed(6)}° N, ${E[0].toFixed(6)}° E`:`Tap the map to drop a pin`;let t=_(O(),r);s(`#nearby`).textContent=t.length?`Within 100 m: `+t.map(e=>e.properties.name).join(`, `):``}function I(e){P(),M({}),f.value=e.original,s(`h2`).textContent=e.original?`Correct a place`:`Add a place`,p.value=e.name,m.value=e.id,m.readOnly=!!e.original,D=!e.original&&e.id===a(e.name),h.value=e.category,b.value=e.source,x.value=e.osm,s(`#osm-field`).hidden=b.value!==`osm`&&!x.value,S.checked=e.confirmed,F(e.pin),E&&n.jumpTo({center:E,zoom:Math.max(n.getZoom(),17)})}function L(){o.querySelector(`[aria-invalid]`)&&M(v(O(),r).errors),k.save(O()),A(`Saved on this device`)}c.oninput=e=>{e.target===f?j(f.value):(e.target===p&&D?m.value=a(p.value):e.target===m?D=!m.value||m.value===a(p.value):e.target===b&&(S.checked=!1,s(`#osm-field`).hidden=b.value!==`osm`&&!x.value),L())};function R(e){E&&E[0]===e[0]&&E[1]===e[1]||(F(e),L())}function z(e){!c.hidden&&!T.getElement().contains(e.originalEvent.target)&&R(e.lngLat.toArray())}n.on(`click`,z),T.on(`dragend`,()=>R(T.getLngLat().toArray())),C.onclick=()=>R(n.getCenter().toArray()),C.onkeydown=e=>{let t={ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,1],ArrowDown:[0,-1]}[e.key];if(!t)return;e.preventDefault();let[r,i]=E??n.getCenter().toArray(),a=(e.shiftKey?.5:5)/111320;R([r+t[0]*a/Math.cos(i*Math.PI/180),i+t[1]*a]),E&&!n.getBounds().contains(E)&&n.setCenter(E)};let B=s(`textarea`),V=s(`#review [role=status]`);async function H(e){try{await navigator.clipboard.writeText(e),B.hidden=!0,V.textContent=`Copied to clipboard.`}catch{B.value=e,B.hidden=!1,B.select(),V.textContent=`Copy the selected text manually.`}}c.onsubmit=e=>{e.preventDefault();let{errors:t,result:i}=v(O(),r);M(t),i?(c.hidden=!0,l.hidden=!1,T.setDraggable(!1),E&&n.setCenter(E),s(`#details`).textContent=i.details,s(`#instruction`).textContent=i.instruction,s(`a`).href=i.url,s(`#copy-entry`).onclick=()=>H(i.snippet),s(`#copy-request`).onclick=()=>H(i.details),s(`#download`).onclick=()=>{let e=document.createElement(`a`);e.href=URL.createObjectURL(new Blob([i.file],{type:`application/geo+json`})),e.download=`places.geojson`,e.click(),setTimeout(()=>URL.revokeObjectURL(e.href),1e3)},V.textContent=``,B.hidden=!0,s(`#editor-content`).scrollTop=0,s(`h3`).focus()):s(`[aria-invalid]`).focus()},s(`#edit`).onclick=()=>{P(),p.focus()},s(`#discard`).onclick=()=>{k.discard(f.value),j(f.value),A(`Draft discarded`),f.focus()};function U(){document.removeEventListener(`keydown`,W),n.off(`click`,z),T.remove(),o.remove(),n.resize(),i()}function W(e){o.inert||e.key!==`Escape`||e.defaultPrevented||e.isComposing||e.target instanceof Element&&e.target.matches(`input, select, textarea`)||U()}s(`#close-editor`).onclick=U,document.addEventListener(`keydown`,W),j(k.latest?.original??``),f.focus()}export{b as openPlaceEditor};