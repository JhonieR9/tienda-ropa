/* ═══════════════════════════════════════════════════════════════
   ESTADO GLOBAL
═══════════════════════════════════════════════════════════════ */
let usuarioActual = null;
let carrito       = [];
let scanTimeout   = null;
let metodoPago    = "efectivo";

const CATEGORIAS = {
  jean_importado:"Jean Importado",
  jean_nacional:"Jean Nacional",
  gorra:"Gorra",
  zapato:"Zapato",
  polo:"Polo",
};
const CAT_CSS = {
  jean_importado:"cat-ji",
  jean_nacional:"cat-jn",
  gorra:"cat-go",
  zapato:"cat-za",
  polo:"cat-po",
};

/* ═══════════════════════════════════════════════════════════════
   HELPERS
═══════════════════════════════════════════════════════════════ */
const fmt = n => "$ " + Number(n).toLocaleString("es-CO");
const fmtDate = iso => new Date(iso).toLocaleString("es-CO",{day:"2-digit",month:"short",year:"numeric",hour:"2-digit",minute:"2-digit"});
const avatarLetter = n => (n||"U").charAt(0).toUpperCase();
const avatarColor  = n => {
  const c=["#2563eb","#7c3aed","#db2777","#059669","#d97706","#0891b2"];
  let s=0; for(const ch of(n||""))s+=ch.charCodeAt(0); return c[s%c.length];
};
const today = () => new Date().toISOString().slice(0,10);
const daysAgo = d => { const dt=new Date(); dt.setDate(dt.getDate()-d); return dt.toISOString().slice(0,10); };
const monthStart = () => new Date(new Date().getFullYear(),new Date().getMonth(),1).toISOString().slice(0,10);

/* ═══════════════════════════════════════════════════════════════
   TOAST
═══════════════════════════════════════════════════════════════ */
function toast(msg, type="success") {
  const icons={success:"fa-circle-check",error:"fa-circle-xmark",info:"fa-circle-info"};
  const el=document.createElement("div");
  el.className=`toast toast-${type}`;
  el.innerHTML=`<i class="fa-solid ${icons[type]||icons.info}"></i><span>${msg}</span>`;
  document.getElementById("toast-container").appendChild(el);
  setTimeout(()=>el.remove(),3400);
}

/* ═══════════════════════════════════════════════════════════════
   API
═══════════════════════════════════════════════════════════════ */
async function api(method, path, body) {
  const opts={method,credentials:"include",headers:{}};
  if(body){opts.headers["Content-Type"]="application/json";opts.body=JSON.stringify(body);}
  const r=await fetch(path,opts);
  if(r.status===401){mostrarLogin();return null;}
  if(!r.ok){const e=await r.json().catch(()=>({detail:r.statusText}));throw new Error(e.detail||"Error en servidor");}
  return r.json();
}

/* ═══════════════════════════════════════════════════════════════
   AUTH
═══════════════════════════════════════════════════════════════ */
async function hacerLogin() {
  const errEl = document.getElementById("login-error");
  errEl.style.display = "none";
  const email = document.getElementById("login-email").value.trim();
  const pass  = document.getElementById("login-pass").value;
  if(!email || !pass) {
    errEl.textContent = "Ingresa tu email y contraseña";
    errEl.style.display = "block";
    return;
  }
  const btn = document.querySelector(".login-box button");
  if(btn){ btn.innerHTML='<span class="spinner" style="border-top-color:#fff;width:14px;height:14px;border-width:2px;display:inline-block"></span> Ingresando…'; btn.disabled=true; }
  try {
    const r = await api("POST", "/auth/login", {email, password:pass});
    if(!r) return;
    usuarioActual = r.usuario;
    mostrarApp();
  } catch(e) {
    errEl.textContent = e.message;
    errEl.style.display = "block";
  } finally {
    if(btn){ btn.innerHTML='<i class="fa-solid fa-right-to-bracket"></i> Ingresar'; btn.disabled=false; }
  }
}

async function hacerLogout() {
  await api("POST","/auth/logout");
  usuarioActual=null;
  mostrarLogin();
}

function mostrarLogin() {
  document.getElementById("login").style.display="flex";
  document.getElementById("app").style.display="none";
}

function mostrarApp() {
  document.getElementById("login").style.display = "none";
  document.getElementById("app").style.display   = "flex";
  try {
    document.getElementById("user-name").textContent = usuarioActual.nombre;
    const av = document.getElementById("user-avatar");
    if(av){ av.textContent = avatarLetter(usuarioActual.nombre); av.style.background = avatarColor(usuarioActual.nombre); }
    const admin = usuarioActual.rol === "admin";
    ["tab-usuarios","tab-usuarios-m"].forEach(id => {
      const el = document.getElementById(id);
      if(el) el.style.display = admin ? "inline-flex" : "none";
    });
    const btnProd = document.getElementById("btn-nuevo-producto");
    if(btnProd) btnProd.style.display = admin ? "inline-flex" : "none";
  } catch(e) { console.warn("mostrarApp UI error:", e); }
  cambiarTab("caja");
  cargarQuickList();
}

/* ═══════════════════════════════════════════════════════════════
   NAV
═══════════════════════════════════════════════════════════════ */
function cambiarTab(tab) {
  // detener cámara si estaba activa
  if (camaraActiva) detenerCamara();
  document.querySelectorAll(".tab").forEach(b=>b.classList.toggle("active",b.dataset.tab===tab));
  document.querySelectorAll(".app-main > section").forEach(s=>s.style.display="none");
  const sec=document.getElementById("tab-"+tab);
  if(sec)sec.style.display="";
  if(tab==="inventario")cargarInventario();
  if(tab==="ventas"){cargarVentas();cargarResumenVentas();}
  if(tab==="usuarios")cargarUsuarios();
  if(tab==="caja")setTimeout(()=>document.getElementById("scan-input").focus(),60);
}

function toggleMenu() {
  document.getElementById("mobile-menu").classList.toggle("open");
}
function cerrarMenu() {
  document.getElementById("mobile-menu").classList.remove("open");
}
function toggleTheme() {
  const html=document.documentElement;
  const next=html.dataset.theme==="dark"?"light":"dark";
  html.dataset.theme=next;
  localStorage.setItem("theme",next);
}

/* ═══════════════════════════════════════════════════════════════
   DOM READY
═══════════════════════════════════════════════════════════════ */
document.addEventListener("DOMContentLoaded",()=>{
  // tema guardado
  const t=localStorage.getItem("theme");
  if(t)document.documentElement.dataset.theme=t;

  // sesión activa
  api("GET","/auth/me").then(u=>{if(u){usuarioActual=u;mostrarApp();}}).catch(()=>{});

  // búsqueda POS con debounce
  document.getElementById("scan-input").addEventListener("input",e=>{
    clearTimeout(scanTimeout);
    const val=e.target.value.trim();
    const res=document.getElementById("scan-results");
    if(!val){res.style.display="none";res.innerHTML="";return;}
    scanTimeout=setTimeout(()=>buscarParaCarrito(val),260);
  });

  // atajos de teclado
  document.addEventListener("keydown",e=>{
    if(e.key==="F2"){e.preventDefault();finalizarVenta();}
    if(e.key==="Escape")cerrarModal();
  });

  document.getElementById("login-pass").addEventListener("keydown",e=>{
    if(e.key==="Enter")hacerLogin();
  });
  document.getElementById("scan-input").addEventListener("keydown",e=>{
    if(e.key==="Escape"){
      document.getElementById("scan-results").style.display="none";
      e.target.value="";
    }
  });
});

/* ═══════════════════════════════════════════════════════════════
   CAJA — BÚSQUEDA
═══════════════════════════════════════════════════════════════ */
async function buscarParaCarrito(q) {
  const res=document.getElementById("scan-results");
  res.style.display="block";
  try {
    // 1. código corto exacto (4 dígitos)
    if(/^\d{4}$/.test(q)){
      const p=await api("GET","/productos/corto/"+q).catch(()=>null);
      if(p){
        const v=p.variantes.find(v=>v.codigo_corto===q);
        if(v){agregarAlCarrito(p,v);res.style.display="none";res.innerHTML="";document.getElementById("scan-input").value="";return;}
      }
    }
    // 2. código de barras
    const pb=await api("GET","/productos/barras/"+encodeURIComponent(q)).catch(()=>null);
    if(pb){
      const v=pb.variantes.find(v=>v.codigo_barras===q);
      if(v){agregarAlCarrito(pb,v);res.style.display="none";res.innerHTML="";document.getElementById("scan-input").value="";return;}
    }
    // 3. búsqueda por nombre
    const lista=await api("GET",`/productos/?q=${encodeURIComponent(q)}`);
    if(!lista||!lista.length){
      res.innerHTML=`<div style="padding:1rem;color:var(--text-3);font-size:.86rem;text-align:center"><i class="fa-solid fa-magnifying-glass"></i> Sin resultados para "${q}"</div>`;
      return;
    }
    res.innerHTML=lista.map(p=>`
      <div class="search-result-item">
        <div style="flex:1;min-width:0">
          <div class="sr-name">${p.nombre}</div>
          <div style="margin-top:.25rem"><span class="badge ${CAT_CSS[p.categoria]||''}">${CATEGORIAS[p.categoria]}</span></div>
          <div class="talla-chips">
            ${p.variantes.map(v=>`
              <button class="talla-chip${v.stock<=0?' agotado':''}"
                ${v.stock>0?`onclick="agregarAlCarrito(${JSON.stringify(p).replace(/"/g,"&quot;")},${JSON.stringify(v).replace(/"/g,"&quot;")})"`:""}>
                ${v.talla}${v.color?' '+v.color:''}
                <span style="font-weight:400;opacity:.65">×${v.stock}</span>
              </button>`).join("")}
          </div>
        </div>
        <div class="sr-price">${fmt(p.precio)}</div>
      </div>`).join("");
  } catch(e){
    res.innerHTML=`<div style="padding:1rem;color:var(--danger);font-size:.86rem">${e.message}</div>`;
  }
}

function agregarAlCarrito(producto, variante) {
  if(variante.stock<=0){toast("Sin stock: "+producto.nombre+" talla "+variante.talla,"error");return;}
  const idx=carrito.findIndex(c=>c.variante.id===variante.id);
  if(idx>=0){
    if(carrito[idx].cantidad>=variante.stock){toast("No hay más stock disponible","error");return;}
    carrito[idx].cantidad++;
  } else {
    carrito.push({producto,variante,cantidad:1});
    // micro-animación en el badge
    const badge=document.getElementById("cart-count");
    badge.style.transform="scale(1.4)";
    setTimeout(()=>badge.style.transform="",200);
  }
  renderCarrito();
  document.getElementById("scan-input").value="";
  document.getElementById("scan-results").style.display="none";
  document.getElementById("scan-results").innerHTML="";
  document.getElementById("scan-input").focus();
}

function quitarDelCarrito(idx){carrito.splice(idx,1);renderCarrito();}
function cambiarCantidad(idx,delta){carrito[idx].cantidad=Math.max(1,carrito[idx].cantidad+delta);renderCarrito();}

function renderCarrito() {
  const el=document.getElementById("cart");
  const total=carrito.reduce((s,c)=>s+c.producto.precio*c.cantidad,0);
  const count=carrito.reduce((s,c)=>s+c.cantidad,0);
  document.getElementById("cart-count").textContent=count;
  document.getElementById("cart-total").textContent=fmt(total);
  document.getElementById("summary-subtotal").textContent=fmt(total);
  if(!carrito.length){
    el.innerHTML=`<div class="cart-empty"><i class="fa-solid fa-cart-shopping"></i><p>Busca o escanea productos</p></div>`;
    return;
  }
  el.innerHTML=carrito.map((c,i)=>`
    <div class="cart-row">
      <div class="cart-row-info">
        <div class="cart-row-name">${c.producto.nombre}</div>
        <div class="cart-row-sub">T${c.variante.talla}${c.variante.color?' · '+c.variante.color:''} · ${fmt(c.producto.precio)}</div>
      </div>
      <div class="qty-ctrl">
        <button class="qty-btn" onclick="cambiarCantidad(${i},-1)" aria-label="Quitar uno"><i class="fa-solid fa-minus"></i></button>
        <span class="qty-num">${c.cantidad}</span>
        <button class="qty-btn" onclick="cambiarCantidad(${i},1)" aria-label="Agregar uno"><i class="fa-solid fa-plus"></i></button>
      </div>
      <div class="cart-row-price num">${fmt(c.producto.precio*c.cantidad)}</div>
      <button class="btn-icon cart-del" onclick="quitarDelCarrito(${i})" aria-label="Eliminar"><i class="fa-solid fa-trash-can"></i></button>
    </div>`).join("");
}

/* ═══════════════════════════════════════════════════════════════
   CAJA — COBRAR
═══════════════════════════════════════════════════════════════ */
async function finalizarVenta() {
  if(!carrito.length){toast("El carrito está vacío","error");return;}
  const subtotal=carrito.reduce((s,c)=>s+c.producto.precio*c.cantidad,0);

  abrirModal(`
    <div class="modal-header">
      <h2><i class="fa-solid fa-money-bill-wave" style="color:var(--success)"></i> Cobrar venta</h2>
      <button class="btn-icon" onclick="cerrarModal()" aria-label="Cerrar"><i class="fa-solid fa-xmark"></i></button>
    </div>
    <div class="modal-body">
      <p class="t-xs c-3" style="margin-bottom:.75rem">Ajusta el precio de cada ítem si aplica descuento.</p>
      ${carrito.map((c,i)=>`
        <div style="display:flex;align-items:center;gap:.75rem;padding:.5rem 0;border-bottom:1px solid var(--border)">
          <div style="flex:1;min-width:0">
            <div class="fw-6 t-sm">${c.producto.nombre}</div>
            <div class="t-xs c-3">Talla ${c.variante.talla} × ${c.cantidad}</div>
          </div>
          <input type="number" id="pi-${i}" value="${c.producto.precio}" min="0" step="1000"
            style="width:120px;text-align:right;font-weight:700;font-variant-numeric:tabular-nums"
            oninput="recalcularTotal()">
        </div>`).join("")}

      <div class="cobro-total-box" style="margin-top:1rem">
        <div class="label">Total a cobrar</div>
        <div class="amount" id="modal-total">${fmt(subtotal)}</div>
      </div>

      <div style="margin-bottom:.5rem">
        <label style="margin-bottom:.5rem">Método de pago</label>
        <div class="pay-methods">
          <button class="pay-method selected" id="pm-efectivo" onclick="seleccionarPago('efectivo')"><i class="fa-solid fa-money-bill"></i>Efectivo</button>
          <button class="pay-method" id="pm-tarjeta" onclick="seleccionarPago('tarjeta')"><i class="fa-solid fa-credit-card"></i>Tarjeta</button>
          <button class="pay-method" id="pm-transferencia" onclick="seleccionarPago('transferencia')"><i class="fa-solid fa-mobile-screen"></i>Transferencia</button>
        </div>
      </div>

      <div id="efectivo-block">
        <div class="form-field">
          <label>¿Con cuánto paga el cliente?</label>
          <input type="number" id="pago-cliente" placeholder="Ej: 200000" step="1000" oninput="calcularCambio()">
        </div>
        <div id="cambio-box" style="display:none" class="cambio-row">
          <span>Cambio</span><span id="cambio-val" class="num"></span>
        </div>
      </div>
    </div>
    <div class="modal-footer">
      <button class="btn-ghost" onclick="cerrarModal()">Cancelar</button>
      <button class="btn-success" onclick="confirmarVenta()"><i class="fa-solid fa-check"></i> Confirmar cobro</button>
    </div>
  `);
  metodoPago="efectivo";
}

function recalcularTotal(){
  let t=0;
  carrito.forEach((_,i)=>{
    const inp=document.getElementById(`pi-${i}`);
    t+=parseFloat(inp?.value||0)*carrito[i].cantidad;
  });
  const el=document.getElementById("modal-total");
  if(el)el.textContent=fmt(t);
  calcularCambio();
}

function seleccionarPago(m){
  metodoPago=m;
  ["efectivo","tarjeta","transferencia"].forEach(x=>{
    const btn=document.getElementById("pm-"+x);
    if(btn)btn.classList.toggle("selected",x===m);
  });
  const eb=document.getElementById("efectivo-block");
  if(eb)eb.style.display=m==="efectivo"?"block":"none";
}

function calcularCambio(){
  const totalEl=document.getElementById("modal-total");
  const pagoEl =document.getElementById("pago-cliente");
  const cambioBox=document.getElementById("cambio-box");
  const cambioVal=document.getElementById("cambio-val");
  if(!totalEl||!pagoEl||!cambioBox||!cambioVal)return;
  const total=parseFloat(totalEl.textContent.replace(/[^0-9]/g,""));
  const pago =parseFloat(pagoEl.value||0);
  if(pago>=total){
    cambioBox.style.display="flex";
    cambioVal.textContent=fmt(pago-total);
  } else {
    cambioBox.style.display="none";
  }
}

async function confirmarVenta(){
  const items=carrito.map((c,i)=>{
    const inp=document.getElementById(`pi-${i}`);
    return{variante_id:c.variante.id,cantidad:c.cantidad,precio_unitario:inp?parseFloat(inp.value):c.producto.precio};
  });
  cerrarModal();
  try{
    const r=await api("POST","/ventas/",{items});
    if(!r)return;
    carrito=[];
    renderCarrito();
    mostrarTicket(r);
    cargarQuickList();
    toast("Venta registrada","success");
  }catch(e){toast("Error: "+e.message,"error");}
}

function mostrarTicket(venta){
  abrirModal(`
    <div class="modal-header">
      <h2><i class="fa-solid fa-circle-check" style="color:var(--success)"></i> Venta #${venta.venta_id} registrada</h2>
      <button class="btn-icon" onclick="cerrarModal()"><i class="fa-solid fa-xmark"></i></button>
    </div>
    <div class="modal-body">
      <div class="ticket">
        <table>
          <thead><tr><th>Producto</th><th>T.</th><th>Cant</th><th style="text-align:right">Precio</th><th style="text-align:right">Subtotal</th></tr></thead>
          <tbody>
            ${venta.items.map(i=>`<tr>
              <td class="wrap-cell">${i.nombre}</td>
              <td>${i.talla}${i.color?' '+i.color:''}</td>
              <td>${i.cantidad}</td>
              <td class="td-price">${fmt(i.precio_unitario)}</td>
              <td class="td-price">${fmt(i.subtotal)}</td>
            </tr>`).join("")}
          </tbody>
        </table>
        <div class="ticket-total">
          <span class="fw-6">Total cobrado</span>
          <span class="ticket-total-val num">${fmt(venta.total)}</span>
        </div>
      </div>
    </div>
    <div class="modal-footer">
      <button class="btn-primary" onclick="cerrarModal()"><i class="fa-solid fa-check"></i> Listo</button>
    </div>
  `);
}

async function cargarQuickList(){
  try{
    const ps=await api("GET","/productos/");
    if(!ps)return;
    document.getElementById("quick-list").innerHTML=ps.slice(0,12).map(p=>{
      const st=p.variantes.reduce((s,v)=>s+v.stock,0);
      return`<div class="quick-card" onclick="enfocarBusqueda('${p.nombre.replace(/'/g,"\\'")}')">
        <div class="qc-name">${p.nombre}</div>
        <div class="qc-price num">${fmt(p.precio)}</div>
        <div class="qc-stock"><i class="fa-solid fa-cubes" style="font-size:.6rem"></i> ${st} uds</div>
      </div>`;
    }).join("");
  }catch(e){}
}

function enfocarBusqueda(nombre){
  const inp=document.getElementById("scan-input");
  inp.value=nombre;inp.focus();
  buscarParaCarrito(nombre);
}

/* ═══════════════════════════════════════════════════════════════
   INVENTARIO
═══════════════════════════════════════════════════════════════ */
let _invData=[];

function stockClass(n){
  if(n===0)return{num:"sn-zero",bar:"sb-zero",label:"Agotado",badge:"badge-red"};
  if(n<5) return{num:"sn-low", bar:"sb-low", label:"Bajo",    badge:"badge-amber"};
  if(n<15)return{num:"sn-mid", bar:"sb-mid", label:"Medio",   badge:"badge-amber"};
  return       {num:"sn-high",bar:"sb-high",label:"OK",       badge:"badge-green"};
}

function stockBar(n,max=30){
  const pct=Math.min(100,Math.round((n/max)*100));
  const sc=stockClass(n);
  return`<div class="stock-bar ${sc.bar}">
    <div class="stock-bar-track"><div class="stock-bar-fill" style="width:${pct}%"></div></div>
    <span class="stock-num ${sc.num}">${n}</span>
  </div>`;
}

async function cargarInventario(){
  const q  =document.getElementById("inv-buscar").value;
  const cat=document.getElementById("inv-categoria").value;
  let url="/productos/?";
  if(q)  url+=`q=${encodeURIComponent(q)}&`;
  if(cat)url+=`categoria=${cat}`;

  const tbody=document.getElementById("inv-body");
  const cards=document.getElementById("inv-cards");

  // skeleton
  tbody.innerHTML=`<tr><td colspan="7">${skelRows(5)}</td></tr>`;
  cards.innerHTML=skelCards(3);

  const ps=await api("GET",url);
  if(!ps)return;
  _invData=ps;

  const totalU=ps.reduce((s,p)=>s+p.variantes.reduce((a,v)=>a+v.stock,0),0);
  const lowCount=ps.filter(p=>p.variantes.reduce((s,v)=>s+v.stock,0)<5).length;
  document.getElementById("stat-total").textContent=ps.length;
  document.getElementById("stat-stock").textContent=totalU;
  document.getElementById("stat-low").textContent=lowCount;

  if(!ps.length){
    tbody.innerHTML=`<tr><td colspan="7"><div class="empty-state"><i class="fa-solid fa-box-open"></i><p>No se encontraron productos</p><button class="btn-primary" style="margin-top:.5rem" onclick="abrirNuevoProducto()"><i class="fa-solid fa-plus"></i> Agregar producto</button></div></td></tr>`;
    cards.innerHTML=`<div class="empty-state"><i class="fa-solid fa-box-open"></i><p>No se encontraron productos</p></div>`;
    return;
  }

  renderInvTable(ps);
  renderInvCards(ps);
}

function renderInvTable(ps){
  document.getElementById("inv-body").innerHTML=ps.map(p=>{
    const st=p.variantes.reduce((s,v)=>s+v.stock,0);
    const sc=stockClass(st);
    return`<tr>
      <td><span class="td-code">${p.codigo}</span></td>
      <td class="wrap-cell" style="min-width:160px"><span class="fw-6">${p.nombre}</span></td>
      <td><span class="badge ${CAT_CSS[p.categoria]||''}">${CATEGORIAS[p.categoria]}</span></td>
      <td class="td-price">${fmt(p.precio)}</td>
      <td>${stockBar(st)}</td>
      <td><span class="badge ${sc.badge}">${sc.label}</span></td>
      <td>
        <div style="display:flex;gap:.25rem">
          <button class="btn-icon" title="Ver detalle" aria-label="Ver detalle" onclick="verProducto(${p.id})"><i class="fa-solid fa-eye"></i></button>
          ${usuarioActual?.rol==='admin'?`
          <button class="btn-icon" title="Editar precio" aria-label="Editar precio" onclick="editarPrecio(${p.id},'${p.nombre.replace(/'/g,"\\'")}',${p.precio})"><i class="fa-solid fa-pen"></i></button>
          <button class="btn-icon" title="Generar etiquetas QR" aria-label="Etiquetas" onclick="descargarEtiquetasProducto(${p.id})"><i class="fa-solid fa-qrcode"></i></button>`:''}
        </div>
      </td>
    </tr>`;
  }).join("");
}

function renderInvCards(ps){
  document.getElementById("inv-cards").innerHTML=ps.map(p=>{
    const st=p.variantes.reduce((s,v)=>s+v.stock,0);
    const sc=stockClass(st);
    return`<div class="inv-card">
      <div class="inv-card-header">
        <div>
          <div class="fw-6 t-base">${p.nombre}</div>
          <div style="margin-top:.25rem"><span class="badge ${CAT_CSS[p.categoria]||''}">${CATEGORIAS[p.categoria]}</span></div>
        </div>
        <div style="text-align:right">
          <div class="td-price t-base">${fmt(p.precio)}</div>
          <span class="badge ${sc.badge}" style="margin-top:.25rem">${sc.label} · ${st}</span>
        </div>
      </div>
      <div style="display:flex;gap:.4rem;margin-top:.5rem">
        <button class="btn-ghost" style="flex:1;padding:.4rem" onclick="verProducto(${p.id})"><i class="fa-solid fa-eye"></i> Ver</button>
        ${usuarioActual?.rol==='admin'?`<button class="btn-ghost" style="flex:1;padding:.4rem" onclick="editarPrecio(${p.id},'${p.nombre.replace(/'/g,"\\'")}',${p.precio})"><i class="fa-solid fa-pen"></i> Precio</button>`:''}
      </div>
    </div>`;
  }).join("");
}

/* ordenar tabla */
let sortState={col:-1,asc:true};
function sortTable(tableId,col){
  const thead=document.querySelector(`#${tableId} thead`);
  thead.querySelectorAll("th").forEach((th,i)=>{
    th.classList.remove("sort-asc","sort-desc");
    if(i===col)th.classList.add(sortState.col===col&&sortState.asc?"sort-desc":"sort-asc");
  });
  const asc=sortState.col===col?!sortState.asc:true;
  sortState={col,asc};
  const sorted=[..._invData].sort((a,b)=>{
    let va,vb;
    if(col===0){va=a.codigo;vb=b.codigo;}
    else if(col===1){va=a.nombre;vb=b.nombre;}
    else if(col===2){va=a.categoria;vb=b.categoria;}
    else if(col===3){va=a.precio;vb=b.precio;}
    else if(col===4){va=a.variantes.reduce((s,v)=>s+v.stock,0);vb=b.variantes.reduce((s,v)=>s+v.stock,0);}
    else return 0;
    if(typeof va==="string")return asc?va.localeCompare(vb):vb.localeCompare(va);
    return asc?va-vb:vb-va;
  });
  renderInvTable(sorted);
}

/* skeletons */
function skelRows(n){
  return Array.from({length:n}).map(()=>`
    <tr>${Array.from({length:7}).map(()=>`<td><div class="skel" style="height:16px;width:${60+Math.random()*40}%"></div></td>`).join("")}</tr>
  `).join("");
}
function skelCards(n){
  return Array.from({length:n}).map(()=>`
    <div class="inv-card"><div class="skel" style="height:18px;margin-bottom:.5rem"></div><div class="skel" style="height:14px;width:60%"></div></div>
  `).join("");
}

async function verProducto(id){
  const p=await api("GET",`/productos/${id}`);
  if(!p)return;
  const admin=usuarioActual?.rol==="admin";
  abrirModal(`
    <div class="modal-header">
      <h2>${p.nombre}</h2>
      <button class="btn-icon" onclick="cerrarModal()"><i class="fa-solid fa-xmark"></i></button>
    </div>
    <div class="modal-body">
      <div style="display:flex;gap:.5rem;flex-wrap:wrap;margin-bottom:1rem">
        <span class="badge ${CAT_CSS[p.categoria]||''}">${CATEGORIAS[p.categoria]}</span>
        <span class="badge badge-blue num"><i class="fa-solid fa-tag"></i> ${fmt(p.precio)}</span>
        <span class="badge badge-gray"><i class="fa-solid fa-barcode"></i> ${p.codigo}</span>
      </div>
      <div class="table-wrap">
        <table>
          <thead><tr><th>Talla</th><th>Color</th><th>Stock actual</th><th>Cód. corto</th><th>Cód. barras</th>${admin?'<th>Nuevo stock</th><th></th>':''}</tr></thead>
          <tbody>
            ${p.variantes.map(v=>`<tr>
              <td>${admin
                ? `<div style="display:flex;gap:.3rem;align-items:center">
                    <input type="text" id="talla-${v.id}" value="${v.talla}"
                      style="width:58px;text-align:center;font-weight:700;font-size:.9rem"
                      onkeydown="if(event.key==='Enter')guardarTalla(${p.id},${v.id})">
                    <button class="btn-icon" style="padding:.25rem" title="Guardar talla" onclick="guardarTalla(${p.id},${v.id})">
                      <i class="fa-solid fa-check" style="font-size:.7rem;color:var(--success)"></i>
                    </button>
                   </div>`
                : `<strong>${v.talla}</strong>`}
              </td>
              <td>${v.color||'—'}</td>
              <td>${stockBar(v.stock,20)}</td>
              <td>${admin?`<div style="display:flex;gap:.3rem;align-items:center">
                <input type="text" id="cc-${v.id}" value="${v.codigo_corto||''}" maxlength="4" placeholder="1000"
                  style="width:68px;text-align:center;font-weight:700;font-size:.95rem;font-variant-numeric:tabular-nums">
                <button class="btn-primary" style="padding:.3rem .55rem" onclick="guardarCodigoCorto(${p.id},${v.id})"><i class="fa-solid fa-check"></i></button>
              </div>`:`<span class="td-code fw-7">${v.codigo_corto||'—'}</span>`}</td>
              <td><span class="td-code">${v.codigo_barras||'—'}</span></td>
              ${admin?`<td>
                <input type="number" id="stk-${v.id}" value="${v.stock}" min="0"
                  style="width:75px;text-align:center;font-weight:700"
                  data-pid="${p.id}" data-vid="${v.id}">
              </td>
              <td>
                <button class="btn-icon" style="color:var(--danger)" title="Eliminar talla ${v.talla}"
                  onclick="eliminarVariante(${p.id},${v.id},'${v.talla}')">
                  <i class="fa-solid fa-trash-can"></i>
                </button>
              </td>`:''}
            </tr>`).join("")}
          </tbody>
        </table>
      </div>
      ${admin?`
      <div style="margin-top:1rem;padding-top:1rem;border-top:1px solid var(--border)">
        <p class="t-sm fw-6" style="margin-bottom:.6rem"><i class="fa-solid fa-plus" style="color:var(--primary)"></i> Agregar talla</p>
        <div style="display:flex;gap:.5rem;flex-wrap:wrap;align-items:flex-end">
          <div class="form-field" style="margin:0;flex:1;min-width:80px;max-width:120px">
            <label>Talla</label>
            <input type="text" id="nueva-talla-val" placeholder="Ej: 44">
          </div>
          <div class="form-field" style="margin:0;flex:1;min-width:80px;max-width:120px">
            <label>Color <span class="c-3">(opc.)</span></label>
            <input type="text" id="nueva-talla-color" placeholder="Azul">
          </div>
          <div class="form-field" style="margin:0;flex:1;min-width:70px;max-width:100px">
            <label>Stock inicial</label>
            <input type="number" id="nueva-talla-stock" value="0" min="0">
          </div>
          <button class="btn-primary" style="margin-bottom:.05rem" onclick="agregarTalla(${p.id})">
            <i class="fa-solid fa-plus"></i> Agregar
          </button>
        </div>
      </div>`:''}
      ${admin?`
      <div style="margin-top:1rem;padding-top:1rem;border-top:1px solid var(--border);display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:.5rem">
        <span class="t-xs c-3"><i class="fa-solid fa-circle-info"></i> Edita los stocks que necesites y guarda todo de una vez</span>
        <button class="btn-success" onclick="guardarTodosLosStocks(${p.id})">
          <i class="fa-solid fa-floppy-disk"></i> Guardar todos los stocks
        </button>
      </div>`:''}
      ${admin?`<div style="margin-top:1rem;padding-top:1rem;border-top:1px solid var(--border)">
        <button class="btn-primary" onclick="descargarEtiquetasProducto(${p.id})">
          <i class="fa-solid fa-qrcode"></i> Descargar etiquetas QR
        </button>
      </div>`:''}
    </div>
    <div class="modal-footer">
      <button class="btn-ghost" onclick="cerrarModal()">Cerrar</button>
      ${admin?`<button class="btn-success" onclick="guardarTodosLosStocks(${p.id})">
        <i class="fa-solid fa-floppy-disk"></i> Guardar stocks
      </button>`:''}
    </div>
  `);
}

async function eliminarVariante(productoId, varianteId, talla) {
  abrirModal(`
    <div class="modal-header">
      <h2><i class="fa-solid fa-trash-can" style="color:var(--danger)"></i> Eliminar talla ${talla}</h2>
      <button class="btn-icon" onclick="cerrarModal()"><i class="fa-solid fa-xmark"></i></button>
    </div>
    <div class="modal-body">
      <p>¿Eliminar la talla <strong>${talla}</strong> de este producto?</p>
      <p class="t-sm c-3" style="margin-top:.5rem">Si tiene ventas registradas no se puede eliminar.</p>
    </div>
    <div class="modal-footer">
      <button class="btn-ghost" onclick="verProducto(${productoId})">Cancelar</button>
      <button class="btn-danger" onclick="confirmarEliminarVariante(${productoId},${varianteId})">
        <i class="fa-solid fa-trash-can"></i> Eliminar
      </button>
    </div>
  `);
}

async function confirmarEliminarVariante(productoId, varianteId) {
  try {
    await api("DELETE", `/productos/${productoId}/variantes/${varianteId}`);
    toast("Talla eliminada", "success");
    cerrarModal();
    cargarInventario();
  } catch(e) {
    toast(e.message, "error");
  }
}

async function guardarTodosLosStocks(productoId) {
  // recoger todos los inputs de stock del modal
  const inputs = document.querySelectorAll(`input[data-pid="${productoId}"]`);
  if (!inputs.length) { toast("No hay stocks para guardar", "error"); return; }

  const btn = document.querySelector(".modal-footer .btn-success");
  if (btn) { btn.disabled = true; btn.innerHTML = '<span class="spinner" style="border-top-color:#fff;width:14px;height:14px;border-width:2px"></span> Guardando…'; }

  let ok = 0, errores = 0;
  for (const input of inputs) {
    const vid = parseInt(input.dataset.vid);
    const val = parseInt(input.value);
    if (isNaN(val) || val < 0) { errores++; continue; }
    try {
      await api("PATCH", `/productos/${productoId}/variantes/${vid}/stock`, { stock: val });
      ok++;
    } catch(e) { errores++; }
  }

  if (errores === 0) {
    toast(`${ok} talla${ok!==1?'s':''} actualizadas`, "success");
    cerrarModal();
    cargarInventario();
  } else {
    toast(`${ok} OK, ${errores} con error`, "info");
    if (btn) { btn.disabled = false; btn.innerHTML = '<i class="fa-solid fa-floppy-disk"></i> Guardar stocks'; }
  }
}

async function agregarTalla(productoId) {
  const talla = document.getElementById("nueva-talla-val")?.value.trim();
  const color = document.getElementById("nueva-talla-color")?.value.trim() || null;
  const stock = parseInt(document.getElementById("nueva-talla-stock")?.value || 0);
  if (!talla) { toast("Escribe la talla antes de agregar", "error"); return; }
  try {
    await api("POST", `/productos/${productoId}/variantes`, { talla, color, stock });
    toast(`Talla ${talla} agregada`, "success");
    verProducto(productoId);
  } catch(e) { toast(e.message, "error"); }
}

async function guardarTalla(pid, vid) {
  const input = document.getElementById(`talla-${vid}`);
  const talla = input?.value.trim();
  if (!talla) { toast("La talla no puede estar vacía", "error"); return; }
  try {
    await api("PATCH", `/productos/${pid}/variantes/${vid}/talla`, { talla });
    toast(`Talla actualizada a ${talla}`, "success");
    verProducto(pid);
  } catch(e) { toast(e.message, "error"); }
}

async function guardarCodigoCorto(pid,vid){
  const val=document.getElementById(`cc-${vid}`).value.trim();
  if(!/^\d{4}$/.test(val)){toast("Debe ser exactamente 4 dígitos","error");return;}
  try{
    await api("PATCH",`/productos/${pid}/variantes/${vid}/codigo-corto`,{codigo_corto:val});
    toast(`Código ${val} asignado`,"success");
    verProducto(pid);
  }catch(e){toast(e.message,"error");}
}

async function actualizarStock(pid,vid){
  const val=parseInt(document.getElementById(`stk-${vid}`).value);
  if(isNaN(val)||val<0){toast("Valor inválido","error");return;}
  try{
    await api("PATCH",`/productos/${pid}/variantes/${vid}/stock`,{stock:val});
    toast("Stock actualizado","success");
    cargarInventario();cerrarModal();
  }catch(e){toast(e.message,"error");}
}

async function editarPrecio(id,nombre,precioActual){
  abrirModal(`
    <div class="modal-header">
      <h2><i class="fa-solid fa-pen" style="color:var(--primary)"></i> Editar producto</h2>
      <button class="btn-icon" onclick="cerrarModal()"><i class="fa-solid fa-xmark"></i></button>
    </div>
    <div class="modal-body">
      <div class="form-field">
        <label>Nombre del producto</label>
        <input type="text" id="edit-nombre" value="${nombre}">
      </div>
      <div class="form-field">
        <label>Precio (COP)</label>
        <input type="number" id="nuevo-precio-val" value="${precioActual}" autofocus>
      </div>
      <div style="background:var(--surface-2);border-radius:var(--r);padding:.75rem;border:1px solid var(--border)">
        <p class="t-xs c-3"><i class="fa-solid fa-circle-info"></i> El cambio de precio aplica a ventas futuras. Las anteriores conservan el precio original.</p>
      </div>
    </div>
    <div class="modal-footer">
      <button class="btn-ghost" onclick="cerrarModal()">Cancelar</button>
      <button class="btn-primary" onclick="guardarEdicionProducto(${id})"><i class="fa-solid fa-check"></i> Guardar</button>
    </div>
  `);
}

async function guardarEdicionProducto(id){
  const nombre=document.getElementById("edit-nombre").value.trim();
  const precio=parseFloat(document.getElementById("nuevo-precio-val").value);
  if(!nombre){toast("El nombre no puede estar vacío","error");return;}
  if(isNaN(precio)||precio<=0){toast("Precio inválido","error");return;}
  try{
    await api("PATCH",`/productos/${id}`,{nombre,precio});
    toast("Producto actualizado","success");
    cargarInventario();cerrarModal();
  }catch(e){toast(e.message,"error");}
}

function abrirNuevoProducto(){
  abrirModal(`
    <div class="modal-header">
      <h2><i class="fa-solid fa-plus" style="color:var(--primary)"></i> Nuevo producto</h2>
      <button class="btn-icon" onclick="cerrarModal()"><i class="fa-solid fa-xmark"></i></button>
    </div>
    <div class="modal-body">
      <div class="form-field">
        <label>Nombre del producto</label>
        <input id="np-nombre" placeholder="Ej: Jean Nacional Desgastado" autofocus>
      </div>
      <div class="form-row">
        <div class="form-field">
          <label>Categoría</label>
          <select id="np-categoria">${Object.entries(CATEGORIAS).map(([v,l])=>`<option value="${v}">${l}</option>`).join("")}</select>
        </div>
        <div class="form-field">
          <label>Precio (COP)</label>
          <input id="np-precio" type="number" placeholder="110000">
        </div>
      </div>
      <div class="form-row">
        <div class="form-field">
          <label>Tallas <span class="c-3">(separadas por coma)</span></label>
          <input id="np-tallas" placeholder="28,30,32,34,36">
        </div>
        <div class="form-field">
          <label>Color <span class="c-3">(opcional)</span></label>
          <input id="np-color" placeholder="Azul">
        </div>
      </div>
      <div class="form-row">
        <div class="form-field">
          <label>Stock inicial por talla</label>
          <input id="np-stock" type="number" value="0" min="0">
        </div>
        <div class="form-field">
          <label>Descripción <span class="c-3">(opcional)</span></label>
          <input id="np-desc" placeholder="">
        </div>
      </div>
    </div>
    <div class="modal-footer">
      <button class="btn-ghost" onclick="cerrarModal()">Cancelar</button>
      <button class="btn-primary" onclick="guardarNuevoProducto()"><i class="fa-solid fa-floppy-disk"></i> Guardar</button>
    </div>
  `);
}

async function guardarNuevoProducto(){
  const nombre    =document.getElementById("np-nombre").value.trim();
  const categoria =document.getElementById("np-categoria").value;
  const precio    =parseFloat(document.getElementById("np-precio").value);
  const descripcion=document.getElementById("np-desc").value.trim();
  const tallasRaw =document.getElementById("np-tallas").value;
  const color     =document.getElementById("np-color").value.trim()||null;
  const stock     =parseInt(document.getElementById("np-stock").value)||0;
  if(!nombre||!precio){toast("Nombre y precio son obligatorios","error");return;}
  const tallas=tallasRaw?tallasRaw.split(",").map(t=>t.trim()).filter(Boolean):["Única"];
  try{
    await api("POST","/productos/",{nombre,categoria,precio,descripcion:descripcion||null,variantes:tallas.map(t=>({talla:t,color,stock}))});
    toast("Producto creado","success");
    cerrarModal();cargarInventario();
  }catch(e){toast(e.message,"error");}
}

/* ═══════════════════════════════════════════════════════════════
   VENTAS
═══════════════════════════════════════════════════════════════ */
async function cargarResumenVentas(){
  try{
    const r=await api("GET","/ventas/reportes/resumen");
    if(!r)return;
    document.getElementById("v-stat-count").textContent=r.total_ventas;
    document.getElementById("v-stat-ingresos").textContent=fmt(r.total_ingresos);
    document.getElementById("v-stat-top").textContent=r.top_productos[0]?.nombre||"—";
  }catch(e){}
}

async function cargarVentas(){
  const desde=document.getElementById("v-desde").value;
  const hasta=document.getElementById("v-hasta").value;
  let url="/ventas/?";
  if(desde)url+=`desde=${desde}&`;
  if(hasta)url+=`hasta=${hasta}`;

  const tbody=document.getElementById("ventas-body");
  tbody.innerHTML=`<tr><td colspan="6"><div class="loading"><div class="spinner"></div> Cargando…</div></td></tr>`;

  const vs=await api("GET",url);
  if(!vs)return;
  if(!vs.length){
    tbody.innerHTML=`<tr><td colspan="6"><div class="empty-state">
      <i class="fa-solid fa-receipt"></i>
      <p>No hay ventas en este período</p>
      <button class="btn-primary" style="margin-top:.5rem" onclick="cambiarTab('caja')"><i class="fa-solid fa-cash-register"></i> Ir a Caja</button>
    </div></td></tr>`;
    return;
  }
  tbody.innerHTML=vs.map(v=>`
    <tr>
      <td><span class="td-code">#${v.id}</span></td>
      <td class="c-2 t-sm" style="white-space:nowrap">${fmtDate(v.creado_en)}</td>
      <td>
        <div style="display:flex;align-items:center;gap:.45rem">
          <div style="width:24px;height:24px;border-radius:50%;background:${avatarColor(v.vendedor)};display:grid;place-items:center;color:#fff;font-size:.68rem;font-weight:700;flex-shrink:0">${avatarLetter(v.vendedor)}</div>
          <span class="t-sm">${v.vendedor}</span>
        </div>
      </td>
      <td><span class="badge badge-gray num">${v.cantidad_items}</span></td>
      <td class="td-price num">${fmt(v.total)}</td>
      <td style="text-align:center"><button class="btn-icon" title="Ver detalle" aria-label="Ver detalle venta ${v.id}" onclick="verVenta(${v.id})"><i class="fa-solid fa-eye"></i></button></td>
    </tr>`).join("");
}

/* atajos de fecha */
function filtroHoy(){
  const h=today();
  document.getElementById("v-desde").value=h;
  document.getElementById("v-hasta").value=h;
  resaltarAtajo("hoy");cargarVentas();
}
function filtro7dias(){
  document.getElementById("v-desde").value=daysAgo(6);
  document.getElementById("v-hasta").value=today();
  resaltarAtajo("7d");cargarVentas();
}
function filtroMes(){
  document.getElementById("v-desde").value=monthStart();
  document.getElementById("v-hasta").value=today();
  resaltarAtajo("mes");cargarVentas();
}
function limpiarFiltrosVentas(){
  document.getElementById("v-desde").value="";
  document.getElementById("v-hasta").value="";
  document.querySelectorAll(".date-shortcut").forEach(b=>b.classList.remove("active"));
  cargarVentas();
}
function resaltarAtajo(key){
  const btns=document.querySelectorAll(".date-shortcut");
  btns.forEach((b,i)=>{b.classList.toggle("active",[0,1,2].indexOf(i)===["hoy","7d","mes"].indexOf(key));});
}

async function verVenta(id){
  const v=await api("GET",`/ventas/${id}`);
  if(!v)return;
  abrirModal(`
    <div class="modal-header">
      <h2><i class="fa-solid fa-receipt" style="color:var(--primary)"></i> Venta #${v.id}</h2>
      <button class="btn-icon" onclick="cerrarModal()"><i class="fa-solid fa-xmark"></i></button>
    </div>
    <div class="modal-body">
      <div style="display:flex;gap:.45rem;margin-bottom:1rem;flex-wrap:wrap">
        <span class="badge badge-gray"><i class="fa-regular fa-clock"></i> ${fmtDate(v.creado_en)}</span>
        <span class="badge badge-blue"><i class="fa-solid fa-user"></i> ${v.vendedor}</span>
      </div>
      <div class="ticket">
        <table>
          <thead><tr><th>Producto</th><th>T.</th><th>Cant</th><th style="text-align:right">P. unit.</th><th style="text-align:right">Subtotal</th></tr></thead>
          <tbody>
            ${v.items.map(i=>`<tr>
              <td class="wrap-cell">${i.nombre}</td>
              <td>${i.talla}${i.color?' '+i.color:''}</td>
              <td>${i.cantidad}</td>
              <td class="td-price num">${fmt(i.precio_unitario)}</td>
              <td class="td-price num">${fmt(i.subtotal)}</td>
            </tr>`).join("")}
          </tbody>
        </table>
        <div class="ticket-total">
          <span class="fw-6">Total</span>
          <span class="ticket-total-val num">${fmt(v.total)}</span>
        </div>
      </div>
    </div>
    <div class="modal-footer">
      <button class="btn-ghost" onclick="cerrarModal()">Cerrar</button>
    </div>
  `);
}

/* ═══════════════════════════════════════════════════════════════
   USUARIOS
═══════════════════════════════════════════════════════════════ */
async function cargarUsuarios(){
  const us=await api("GET","/auth/usuarios");
  if(!us)return;
  document.getElementById("usuarios-body").innerHTML=us.map(u=>`
    <tr>
      <td>
        <div style="display:flex;align-items:center;gap:.6rem">
          <div class="u-avatar" style="background:${avatarColor(u.nombre)}">${avatarLetter(u.nombre)}</div>
          <span class="fw-6">${u.nombre}</span>
        </div>
      </td>
      <td class="c-2 t-sm">${u.email}</td>
      <td><span class="badge ${u.rol==='admin'?'badge-blue':'badge-gray'}">${u.rol}</span></td>
      <td><span class="badge ${u.activo?'badge-green':'badge-red'}">${u.activo?'Activo':'Inactivo'}</span></td>
      <td>${u.id!==usuarioActual.id&&u.activo
        ?`<button class="btn-danger" style="padding:.32rem .65rem;font-size:.78rem" onclick="desactivarUsuario(${u.id})"><i class="fa-solid fa-ban"></i> Desactivar</button>`
        :''}</td>
    </tr>`).join("");
}

function abrirNuevoUsuario(){
  abrirModal(`
    <div class="modal-header">
      <h2><i class="fa-solid fa-user-plus" style="color:var(--primary)"></i> Nuevo usuario</h2>
      <button class="btn-icon" onclick="cerrarModal()"><i class="fa-solid fa-xmark"></i></button>
    </div>
    <div class="modal-body">
      <div class="form-field">
        <label>Nombre completo</label>
        <input id="nuevo-nombre-m" placeholder="Ej: María González" autofocus>
      </div>
      <div class="form-row">
        <div class="form-field">
          <label>Correo electrónico</label>
          <input id="nuevo-email-m" type="email" placeholder="usuario@tienda.com">
        </div>
        <div class="form-field">
          <label>Contraseña</label>
          <input id="nuevo-pass-m" type="password" placeholder="Mínimo 6 caracteres">
        </div>
      </div>
      <div class="form-field">
        <label>Rol</label>
        <select id="nuevo-rol-m">
          <option value="vendedor">Vendedor — solo vender y consultar</option>
          <option value="admin">Administrador — acceso completo</option>
        </select>
      </div>
    </div>
    <div class="modal-footer">
      <button class="btn-ghost" onclick="cerrarModal()">Cancelar</button>
      <button class="btn-primary" onclick="crearUsuario()"><i class="fa-solid fa-floppy-disk"></i> Crear usuario</button>
    </div>
  `);
}

async function crearUsuario(){
  const nombre=document.getElementById("nuevo-nombre-m").value.trim();
  const email =document.getElementById("nuevo-email-m").value.trim();
  const pass  =document.getElementById("nuevo-pass-m").value;
  const rol   =document.getElementById("nuevo-rol-m").value;
  if(!nombre||!email||!pass){toast("Completa todos los campos","error");return;}
  try{
    await api("POST","/auth/usuarios",{nombre,email,password:pass,rol});
    toast("Usuario creado","success");cerrarModal();cargarUsuarios();
  }catch(e){toast(e.message,"error");}
}

async function desactivarUsuario(id){
  abrirModal(`
    <div class="modal-header">
      <h2><i class="fa-solid fa-triangle-exclamation" style="color:var(--warning)"></i> Confirmar desactivación</h2>
      <button class="btn-icon" onclick="cerrarModal()"><i class="fa-solid fa-xmark"></i></button>
    </div>
    <div class="modal-body">
      <p>¿Desactivar este usuario? No podrá iniciar sesión hasta que un administrador lo reactive.</p>
    </div>
    <div class="modal-footer">
      <button class="btn-ghost" onclick="cerrarModal()">Cancelar</button>
      <button class="btn-danger" onclick="confirmarDesactivar(${id})"><i class="fa-solid fa-ban"></i> Desactivar</button>
    </div>
  `);
}

async function confirmarDesactivar(id){
  cerrarModal();
  await api("DELETE",`/auth/usuarios/${id}`);
  toast("Usuario desactivado","info");
  cargarUsuarios();
}

/* ═══════════════════════════════════════════════════════════════
   MODAL
═══════════════════════════════════════════════════════════════ */
function abrirModal(html){
  document.getElementById("modal-content").innerHTML=html;
  document.getElementById("modal-bg").classList.add("open");
}
function cerrarModal(){
  document.getElementById("modal-bg").classList.remove("open");
}

/* ═══════════════════════════════════════════════════════════════
   ESCÁNER QR — CÁMARA
═══════════════════════════════════════════════════════════════ */
let qrScanner = null;
let camaraActiva = false;

async function toggleCamara() {
  if (camaraActiva) {
    detenerCamara();
  } else {
    iniciarCamara();
  }
}

async function iniciarCamara() {
  const container = document.getElementById("qr-reader-container");
  const btn       = document.getElementById("btn-camara");
  const estado    = document.getElementById("qr-estado");

  container.classList.add("visible");
  btn.classList.add("activo");
  btn.innerHTML = '<i class="fa-solid fa-xmark"></i>';
  btn.title = "Cerrar cámara";
  estado.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Iniciando cámara…';
  camaraActiva = true;

  try {
    qrScanner = new Html5Qrcode("qr-reader");

    // preferir cámara trasera en móvil
    const cameras = await Html5Qrcode.getCameras();
    if (!cameras || cameras.length === 0) {
      estado.innerHTML = '<i class="fa-solid fa-triangle-exclamation"></i> No se encontró cámara';
      return;
    }

    // elegir cámara trasera si existe
    const camara = cameras.find(c => /back|rear|environment/i.test(c.label)) || cameras[cameras.length - 1];

    await qrScanner.start(
      camara.id,
      { fps: 10, qrbox: { width: 220, height: 220 }, aspectRatio: 1.5 },
      (codigoDecodificado) => {
        // éxito — procesar código
        estado.innerHTML = `<i class="fa-solid fa-circle-check" style="color:var(--success)"></i> Código detectado: <strong>${codigoDecodificado}</strong>`;
        detenerCamara();
        document.getElementById("scan-input").value = codigoDecodificado;
        buscarParaCarrito(codigoDecodificado);
      },
      () => {
        // frame sin QR — normal, no hacer nada
      }
    );

    estado.innerHTML = '<i class="fa-solid fa-camera" style="color:var(--primary)"></i> Apunta la cámara al código QR de la prenda';

  } catch(e) {
    console.error("Error cámara:", e);
    estado.innerHTML = `<i class="fa-solid fa-triangle-exclamation" style="color:var(--danger)"></i> ${e.message || "No se pudo acceder a la cámara"}`;
    camaraActiva = false;
    btn.classList.remove("activo");
    btn.innerHTML = '<i class="fa-solid fa-camera"></i>';
  }
}

function detenerCamara() {
  const container = document.getElementById("qr-reader-container");
  const btn       = document.getElementById("btn-camara");

  if (qrScanner) {
    qrScanner.stop().catch(() => {});
    qrScanner = null;
  }
  container.classList.remove("visible");
  btn.classList.remove("activo");
  btn.innerHTML = '<i class="fa-solid fa-camera"></i>';
  btn.title = "Escanear con cámara";
  camaraActiva = false;
}

/* ═══════════════════════════════════════════════════════════════
   ETIQUETAS QR
═══════════════════════════════════════════════════════════════ */
function descargarEtiquetasProducto(productoId){
  const url=`/etiquetas/producto/${productoId}`;
  abrirModal(`
    <div class="modal-header">
      <h2><i class="fa-solid fa-qrcode" style="color:var(--primary)"></i> Generar etiquetas</h2>
      <button class="btn-icon" onclick="cerrarModal()"><i class="fa-solid fa-xmark"></i></button>
    </div>
    <div class="modal-body">
      <p class="c-2" style="margin-bottom:1.25rem">Se generará un PDF con una etiqueta por cada talla que tenga código corto asignado.</p>
      <div style="background:var(--surface-2);border-radius:var(--r);padding:1rem;border:1px solid var(--border);margin-bottom:1rem">
        <div class="fw-6 t-sm" style="margin-bottom:.5rem"><i class="fa-solid fa-lightbulb" style="color:var(--warning)"></i> Cómo usar</div>
        <ol style="padding-left:1.2rem;line-height:1.9;font-size:.84rem;color:var(--text-2)">
          <li>Descarga e imprime el PDF</li>
          <li>Corta cada etiqueta y pégala en la prenda</li>
          <li>En la caja, abre la cámara del celular y escanea el QR</li>
          <li>El código aparece en el buscador y agrega el producto</li>
        </ol>
      </div>
    </div>
    <div class="modal-footer">
      <button class="btn-ghost" onclick="cerrarModal()">Cancelar</button>
      <button class="btn-primary" id="btn-dl-prod" onclick="fetchPDF('/etiquetas/producto/${productoId}','etiquetas_${productoId}.pdf')">
        <i class="fa-solid fa-file-pdf"></i> Descargar PDF
      </button>
    </div>
  `);
}

function abrirModalEtiqueta(productoId, varianteId, talla, codigoCorto){
  abrirModal(`
    <div class="modal-header">
      <h2><i class="fa-solid fa-qrcode" style="color:var(--primary)"></i> Etiqueta — Talla ${talla}</h2>
      <button class="btn-icon" onclick="cerrarModal()"><i class="fa-solid fa-xmark"></i></button>
    </div>
    <div class="modal-body">
      <div style="background:var(--surface-2);border-radius:var(--r);padding:1rem;text-align:center;border:1px solid var(--border);margin-bottom:1rem">
        <div class="t-xs c-3" style="margin-bottom:.35rem">Código corto</div>
        <div style="font-size:2.5rem;font-weight:800;font-variant-numeric:tabular-nums;letter-spacing:.1em">${codigoCorto}</div>
      </div>
      <label style="margin-bottom:.5rem">¿Cuántas copias necesitas?</label>
      <input type="number" id="cant-etiquetas" value="1" min="1" max="50" style="max-width:120px">
    </div>
    <div class="modal-footer">
      <button class="btn-ghost" onclick="cerrarModal()">Cancelar</button>
      <button class="btn-primary" onclick="descargarEtiquetaVariante(${varianteId})">
        <i class="fa-solid fa-file-pdf"></i> Descargar PDF
      </button>
    </div>
  `);
}

function descargarEtiquetaVariante(varianteId,talla){
  const cant=parseInt(document.getElementById("cant-etiquetas")?.value||1);
  fetchPDF(`/etiquetas/variante/${varianteId}?cantidad=${cant}`,`etiqueta_talla_${talla||varianteId}.pdf`);
}

async function fetchPDF(url, filename){
  const btn=document.querySelector(".modal-footer .btn-primary");
  if(btn){btn.disabled=true;btn.innerHTML='<span class="spinner" style="border-top-color:#fff;width:14px;height:14px;border-width:2px"></span> Generando...';}
  try{
    const r=await fetch(url,{credentials:"include"});
    if(!r.ok){
      const err=await r.json().catch(()=>({detail:r.statusText}));
      toast("Error al generar PDF: "+(err.detail||r.statusText),"error");
      return;
    }
    const blob=await r.blob();
    const objUrl=URL.createObjectURL(blob);
    const a=document.createElement("a");
    a.href=objUrl; a.download=filename;
    document.body.appendChild(a); a.click(); document.body.removeChild(a);
    setTimeout(()=>URL.revokeObjectURL(objUrl),5000);
    cerrarModal();
    toast("PDF generado — revisa tus descargas","success");
  }catch(e){toast("Error: "+e.message,"error");}
  finally{if(btn){btn.disabled=false;btn.innerHTML='<i class="fa-solid fa-file-pdf"></i> Descargar PDF';}}
}
