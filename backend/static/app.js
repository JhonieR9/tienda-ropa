// ─── Estado global ───────────────────────────────────────────────────────────
let usuarioActual = null;
let carrito = [];
let scanTimeout = null;

const CATEGORIAS = {
  jean_importado: "Jean Importado",
  jean_nacional:  "Jean Nacional",
  gorra:          "Gorra",
  zapato:         "Zapato",
  polo:           "Polo",
};

const CAT_COLORS = {
  jean_importado: "badge-blue",
  jean_nacional:  "badge-gray",
  gorra:          "badge-yellow",
  zapato:         "badge-green",
  polo:           "badge-blue",
};

function fmt(n) {
  return "$ " + Number(n).toLocaleString("es-CO");
}

function fmtDate(iso) {
  return new Date(iso).toLocaleString("es-CO", {
    day:"2-digit", month:"short", year:"numeric", hour:"2-digit", minute:"2-digit"
  });
}

function avatarLetter(nombre) {
  return (nombre || "U").charAt(0).toUpperCase();
}

function avatarColor(nombre) {
  const colors = ["#2563eb","#7c3aed","#db2777","#059669","#d97706","#0891b2"];
  let sum = 0;
  for (let c of (nombre||"")) sum += c.charCodeAt(0);
  return colors[sum % colors.length];
}

// ─── Toast ────────────────────────────────────────────────────────────────────
function toast(msg, type = "success") {
  const icons = { success:"fa-circle-check", error:"fa-circle-xmark", info:"fa-circle-info" };
  const el = document.createElement("div");
  el.className = `toast toast-${type}`;
  el.innerHTML = `<i class="fa-solid ${icons[type]||icons.info}"></i> ${msg}`;
  document.getElementById("toast-container").appendChild(el);
  setTimeout(() => el.remove(), 3200);
}

// ─── API helper ──────────────────────────────────────────────────────────────
async function api(method, path, body) {
  const opts = { method, credentials: "include", headers: {} };
  if (body) {
    opts.headers["Content-Type"] = "application/json";
    opts.body = JSON.stringify(body);
  }
  const r = await fetch(path, opts);
  if (r.status === 401) { mostrarLogin(); return null; }
  if (!r.ok) {
    const err = await r.json().catch(() => ({ detail: r.statusText }));
    throw new Error(err.detail || "Error en el servidor");
  }
  return r.json();
}

// ─── Auth ────────────────────────────────────────────────────────────────────
async function hacerLogin() {
  const errEl = document.getElementById("login-error");
  errEl.style.display = "none";
  const email = document.getElementById("login-email").value;
  const pass  = document.getElementById("login-pass").value;
  const btn   = document.querySelector("#login button");
  btn.innerHTML = '<span class="spinner" style="border-top-color:#fff"></span> Ingresando...';
  btn.disabled = true;
  try {
    const resp = await api("POST", "/auth/login", { email, password: pass });
    if (!resp) return;
    usuarioActual = resp.usuario;
    mostrarApp();
  } catch(e) {
    errEl.textContent = e.message;
    errEl.style.display = "block";
  } finally {
    btn.innerHTML = '<i class="fa-solid fa-right-to-bracket"></i> Ingresar';
    btn.disabled = false;
  }
}

async function hacerLogout() {
  await api("POST", "/auth/logout");
  usuarioActual = null;
  mostrarLogin();
}

function mostrarLogin() {
  document.getElementById("login").style.display = "flex";
  document.getElementById("app").style.display   = "none";
}

function mostrarApp() {
  document.getElementById("login").style.display = "none";
  document.getElementById("app").style.display   = "flex";

  document.getElementById("user-name").textContent   = usuarioActual.nombre;
  document.getElementById("user-avatar").textContent = avatarLetter(usuarioActual.nombre);
  document.getElementById("user-avatar").style.background = avatarColor(usuarioActual.nombre);

  const esAdmin = usuarioActual.rol === "admin";
  document.getElementById("tab-usuarios").style.display      = esAdmin ? "inline-flex" : "none";
  document.getElementById("btn-nuevo-producto").style.display = esAdmin ? "inline-flex" : "none";

  cambiarTab("caja");
  cargarQuickList();
}

// ─── Tabs ────────────────────────────────────────────────────────────────────
function cambiarTab(tab) {
  document.querySelectorAll(".tab").forEach(b => b.classList.toggle("active", b.dataset.tab === tab));
  document.querySelectorAll(".app-main > section").forEach(s => s.style.display = "none");
  document.getElementById("tab-" + tab).style.display = "";
  if (tab === "inventario") cargarInventario();
  if (tab === "ventas")     { cargarVentas(); cargarResumenVentas(); }
  if (tab === "usuarios")   cargarUsuarios();
  if (tab === "caja")       setTimeout(() => document.getElementById("scan-input").focus(), 50);
}

// ─── DOMContentLoaded ────────────────────────────────────────────────────────
document.addEventListener("DOMContentLoaded", () => {
  api("GET", "/auth/me").then(u => {
    if (u) { usuarioActual = u; mostrarApp(); }
  }).catch(() => {});

  document.getElementById("scan-input").addEventListener("input", e => {
    clearTimeout(scanTimeout);
    const val = e.target.value.trim();
    const resultsEl = document.getElementById("scan-results");
    if (!val) { resultsEl.style.display = "none"; resultsEl.innerHTML = ""; return; }
    scanTimeout = setTimeout(() => buscarParaCarrito(val), 280);
  });

  document.getElementById("login-pass").addEventListener("keydown", e => {
    if (e.key === "Enter") hacerLogin();
  });

  document.getElementById("scan-input").addEventListener("keydown", e => {
    if (e.key === "Escape") {
      document.getElementById("scan-results").style.display = "none";
      e.target.value = "";
    }
  });
});

// ─── Búsqueda POS ────────────────────────────────────────────────────────────
async function buscarParaCarrito(q) {
  const resultsEl = document.getElementById("scan-results");
  try {
    // 1. Si son exactamente 4 dígitos → buscar por código corto directo
    if (/^\d{4}$/.test(q)) {
      const byCorto = await api("GET", "/productos/corto/" + q).catch(() => null);
      if (byCorto) {
        const variante = byCorto.variantes.find(v => v.codigo_corto === q);
        if (variante) {
          agregarAlCarrito(byCorto, variante);
          document.getElementById("scan-input").value = "";
          resultsEl.style.display = "none";
          resultsEl.innerHTML = "";
          return;
        }
      }
    }

    // 2. Intentar por código de barras
    const byBarras = await api("GET", "/productos/barras/" + encodeURIComponent(q)).catch(() => null);
    if (byBarras) {
      const variante = byBarras.variantes.find(v => v.codigo_barras === q);
      if (variante) {
        agregarAlCarrito(byBarras, variante);
        document.getElementById("scan-input").value = "";
        resultsEl.style.display = "none";
        resultsEl.innerHTML = "";
        return;
      }
    }
    const lista = await api("GET", `/productos/?q=${encodeURIComponent(q)}`);
    if (!lista || !lista.length) {
      resultsEl.style.display = "block";
      resultsEl.innerHTML = `<div style="padding:1rem;color:var(--text-3);font-size:.88rem;text-align:center"><i class="fa-solid fa-magnifying-glass"></i> Sin resultados para "${q}"</div>`;
      return;
    }
    resultsEl.style.display = "block";
    resultsEl.innerHTML = lista.map(p => `
      <div class="search-result-item">
        <div style="flex:1;min-width:0">
          <div class="search-result-name">${p.nombre}</div>
          <div class="search-result-cat"><span class="badge ${CAT_COLORS[p.categoria]||'badge-gray'}">${CATEGORIAS[p.categoria]}</span></div>
          <div class="talla-chips" style="margin-top:.5rem">
            ${p.variantes.map(v => `
              <button class="talla-chip ${v.stock<=0?'agotado':''}"
                onclick="${v.stock>0?`agregarAlCarrito(${JSON.stringify(p).replace(/"/g,"&quot;")},${JSON.stringify(v).replace(/"/g,"&quot;")})`:'void 0'}">
                ${v.talla}${v.color?' '+v.color:''}<span style="font-weight:400;opacity:.7"> ×${v.stock}</span>
              </button>`).join("")}
          </div>
        </div>
        <div class="search-result-price">${fmt(p.precio)}</div>
      </div>`).join("");
  } catch(e) {
    resultsEl.style.display = "block";
    resultsEl.innerHTML = `<div style="padding:1rem;color:var(--danger);font-size:.88rem">${e.message}</div>`;
  }
}

function agregarAlCarrito(producto, variante) {
  if (variante.stock <= 0) { toast("Sin stock: " + producto.nombre + " talla " + variante.talla, "error"); return; }
  const idx = carrito.findIndex(c => c.variante.id === variante.id);
  if (idx >= 0) {
    if (carrito[idx].cantidad >= variante.stock) { toast("No hay más stock disponible", "error"); return; }
    carrito[idx].cantidad++;
  } else {
    carrito.push({ producto, variante, cantidad: 1 });
  }
  renderCarrito();
  document.getElementById("scan-input").value = "";
  document.getElementById("scan-results").style.display = "none";
  document.getElementById("scan-results").innerHTML = "";
  document.getElementById("scan-input").focus();
}

function quitarDelCarrito(idx) {
  carrito.splice(idx, 1);
  renderCarrito();
}

function cambiarCantidad(idx, delta) {
  carrito[idx].cantidad = Math.max(1, carrito[idx].cantidad + delta);
  renderCarrito();
}

function renderCarrito() {
  const el    = document.getElementById("cart");
  const total = carrito.reduce((s, c) => s + c.producto.precio * c.cantidad, 0);
  const count = carrito.reduce((s, c) => s + c.cantidad, 0);

  document.getElementById("cart-count").textContent   = count;
  document.getElementById("cart-total").textContent   = fmt(total);
  document.getElementById("summary-subtotal").textContent = fmt(total);

  if (!carrito.length) {
    el.innerHTML = `<div class="cart-empty"><i class="fa-solid fa-cart-shopping"></i><p>Busca o escanea productos para agregarlos</p></div>`;
    return;
  }

  el.innerHTML = carrito.map((c, i) => `
    <div class="cart-row">
      <div class="cart-row-info">
        <div class="cart-row-name">${c.producto.nombre}</div>
        <div class="cart-row-sub">Talla ${c.variante.talla}${c.variante.color?' · '+c.variante.color:''} · ${fmt(c.producto.precio)} c/u</div>
      </div>
      <div class="qty-ctrl">
        <button class="qty-btn" onclick="cambiarCantidad(${i},-1)"><i class="fa-solid fa-minus"></i></button>
        <span class="qty-num">${c.cantidad}</span>
        <button class="qty-btn" onclick="cambiarCantidad(${i},1)"><i class="fa-solid fa-plus"></i></button>
      </div>
      <div class="cart-row-price">${fmt(c.producto.precio * c.cantidad)}</div>
      <button class="btn-icon cart-del" onclick="quitarDelCarrito(${i})"><i class="fa-solid fa-trash-can"></i></button>
    </div>`).join("");
}

async function finalizarVenta() {
  if (!carrito.length) { toast("El carrito está vacío", "error"); return; }

  const itemsHtml = carrito.map((c, i) => `
    <div style="display:flex;align-items:center;justify-content:space-between;padding:.5rem 0;border-bottom:1px solid var(--border)">
      <div style="flex:1;min-width:0">
        <div style="font-weight:600;font-size:.88rem">${c.producto.nombre}</div>
        <div style="font-size:.78rem;color:var(--text-3)">Talla ${c.variante.talla} × ${c.cantidad}</div>
      </div>
      <div style="display:flex;align-items:center;gap:.5rem">
        <input type="number" id="precio-item-${i}" value="${c.producto.precio}"
          min="0" step="1000" style="width:110px;text-align:right;font-weight:700"
          oninput="recalcularTotal()">
      </div>
    </div>`).join("");

  const subtotal = carrito.reduce((s,c) => s + c.producto.precio * c.cantidad, 0);

  abrirModal(`
    <div class="modal-header">
      <h2><i class="fa-solid fa-money-bill-wave" style="color:var(--success)"></i> Confirmar cobro</h2>
      <button class="btn-icon" onclick="cerrarModal()"><i class="fa-solid fa-xmark"></i></button>
    </div>
    <div class="modal-body">
      <p style="font-size:.82rem;color:var(--text-3);margin-bottom:.75rem">Puedes ajustar el precio de cada ítem antes de cobrar.</p>
      ${itemsHtml}
      <div style="margin-top:1rem;background:var(--bg);border-radius:var(--radius);padding:1rem">
        <div style="display:flex;justify-content:space-between;font-size:.85rem;color:var(--text-2);margin-bottom:.4rem">
          <span>Subtotal original</span><span>${fmt(subtotal)}</span>
        </div>
        <div style="display:flex;justify-content:space-between;align-items:center;border-top:2px solid var(--border);padding-top:.75rem;margin-top:.5rem">
          <span style="font-weight:700;font-size:1rem">Total a cobrar</span>
          <span id="modal-total" style="font-size:1.5rem;font-weight:800;color:var(--success)">${fmt(subtotal)}</span>
        </div>
      </div>
    </div>
    <div class="modal-footer">
      <button class="btn-ghost" onclick="cerrarModal()">Cancelar</button>
      <button class="btn-success" onclick="confirmarVenta()"><i class="fa-solid fa-check"></i> Confirmar cobro</button>
    </div>
  `);
}

function recalcularTotal() {
  let total = 0;
  carrito.forEach((c, i) => {
    const input = document.getElementById(`precio-item-${i}`);
    const precio = parseFloat(input?.value || c.producto.precio);
    total += precio * c.cantidad;
  });
  const el = document.getElementById("modal-total");
  if (el) el.textContent = fmt(total);
}

async function confirmarVenta() {
  // leer precios ajustados del modal
  const itemsConPrecio = carrito.map((c, i) => {
    const input = document.getElementById(`precio-item-${i}`);
    const precioAjustado = input ? parseFloat(input.value) : c.producto.precio;
    return { variante_id: c.variante.id, cantidad: c.cantidad, precio_unitario: precioAjustado };
  });

  cerrarModal();
  try {
    const resp = await api("POST", "/ventas/", { items: itemsConPrecio });
    if (!resp) return;
    carrito = [];
    renderCarrito();
    mostrarTicket(resp);
    cargarQuickList();
    toast("Venta registrada exitosamente", "success");
  } catch(e) {
    toast("Error al registrar venta: " + e.message, "error");
  }
}

function mostrarTicket(venta) {
  abrirModal(`
    <div class="modal-header">
      <h2><i class="fa-solid fa-circle-check" style="color:var(--success)"></i> Venta #${venta.venta_id}</h2>
      <button class="btn-icon" onclick="cerrarModal()"><i class="fa-solid fa-xmark"></i></button>
    </div>
    <div class="modal-body">
      <div class="ticket">
        <table>
          <thead><tr><th>Producto</th><th>Talla</th><th>Cant</th><th>Precio</th><th>Subtotal</th></tr></thead>
          <tbody>
            ${venta.items.map(i=>`<tr>
              <td>${i.nombre}</td>
              <td>${i.talla}${i.color?' '+i.color:''}</td>
              <td>${i.cantidad}</td>
              <td>${fmt(i.precio_unitario)}</td>
              <td><strong>${fmt(i.subtotal)}</strong></td>
            </tr>`).join("")}
          </tbody>
        </table>
        <div class="ticket-total">
          <span style="font-weight:600">Total cobrado</span>
          <span>${fmt(venta.total)}</span>
        </div>
      </div>
    </div>
    <div class="modal-footer">
      <button class="btn-primary" onclick="cerrarModal()"><i class="fa-solid fa-check"></i> Listo</button>
    </div>
  `);
}

async function cargarQuickList() {
  try {
    const productos = await api("GET", "/productos/");
    if (!productos) return;
    const el = document.getElementById("quick-list");
    el.innerHTML = productos.slice(0, 12).map(p => {
      const stock = p.variantes.reduce((s,v)=>s+v.stock, 0);
      return `<div class="quick-prod-card" onclick="enfocarBusqueda('${p.nombre.replace(/'/g,"\\'")}')">
        <div class="quick-prod-name">${p.nombre}</div>
        <div class="quick-prod-price">${fmt(p.precio)}</div>
        <div class="quick-prod-stock"><i class="fa-solid fa-cubes" style="font-size:.65rem"></i> ${stock} uds</div>
      </div>`;
    }).join("");
  } catch(e) {}
}

function enfocarBusqueda(nombre) {
  const inp = document.getElementById("scan-input");
  inp.value = nombre;
  inp.focus();
  buscarParaCarrito(nombre);
}

// ─── Inventario ──────────────────────────────────────────────────────────────
async function cargarInventario() {
  const q   = document.getElementById("inv-buscar").value;
  const cat = document.getElementById("inv-categoria").value;
  let url = "/productos/?";
  if (q)   url += `q=${encodeURIComponent(q)}&`;
  if (cat) url += `categoria=${cat}`;

  const tbody = document.getElementById("inv-body");
  tbody.innerHTML = `<tr><td colspan="7"><div class="loading"><div class="spinner"></div> Cargando...</div></td></tr>`;

  const productos = await api("GET", url);
  if (!productos) return;

  // stats
  const totalUnidades = productos.reduce((s,p) => s + p.variantes.reduce((a,v)=>a+v.stock,0), 0);
  const lowStock = productos.filter(p => p.variantes.reduce((s,v)=>s+v.stock,0) < 5).length;
  document.getElementById("stat-total").textContent  = productos.length;
  document.getElementById("stat-stock").textContent  = totalUnidades;
  document.getElementById("stat-low").textContent    = lowStock;

  if (!productos.length) {
    tbody.innerHTML = `<tr><td colspan="7"><div class="empty-state"><i class="fa-solid fa-box-open"></i><p>No se encontraron productos</p></div></td></tr>`;
    return;
  }

  tbody.innerHTML = productos.map(p => {
    const stockTotal = p.variantes.reduce((s,v)=>s+v.stock, 0);
    let stockClass = "stock-ok", stockLabel = "Disponible", badgeClass = "badge-green";
    if (stockTotal === 0)   { stockClass = "stock-zero"; stockLabel = "Agotado";   badgeClass = "badge-red";    }
    else if (stockTotal < 5){ stockClass = "stock-low";  stockLabel = "Bajo stock"; badgeClass = "badge-yellow"; }

    return `<tr>
      <td><span class="td-code">${p.codigo}</span></td>
      <td><strong>${p.nombre}</strong></td>
      <td><span class="badge ${CAT_COLORS[p.categoria]||'badge-gray'}">${CATEGORIAS[p.categoria]}</span></td>
      <td><strong>${fmt(p.precio)}</strong></td>
      <td><span class="${stockClass}">${stockTotal}</span></td>
      <td><span class="badge ${badgeClass}">${stockLabel}</span></td>
      <td>
        <div style="display:flex;gap:.4rem">
          <button class="btn-icon" title="Ver detalle" onclick="verProducto(${p.id})"><i class="fa-solid fa-eye"></i></button>
          ${usuarioActual?.rol==='admin'?`<button class="btn-icon" title="Editar precio" onclick="editarPrecio(${p.id},'${p.nombre.replace(/'/g,"\\'")}',${p.precio})"><i class="fa-solid fa-pen"></i></button>`:''}
        </div>
      </td>
    </tr>`;
  }).join("");
}

async function verProducto(id) {
  const p = await api("GET", `/productos/${id}`);
  if (!p) return;
  const esAdmin = usuarioActual?.rol === "admin";
  abrirModal(`
    <div class="modal-header">
      <h2>${p.nombre}</h2>
      <button class="btn-icon" onclick="cerrarModal()"><i class="fa-solid fa-xmark"></i></button>
    </div>
    <div class="modal-body">
      <div style="display:flex;gap:.6rem;margin-bottom:1.25rem;flex-wrap:wrap">
        <span class="badge ${CAT_COLORS[p.categoria]||'badge-gray'}">${CATEGORIAS[p.categoria]}</span>
        <span class="badge badge-blue"><i class="fa-solid fa-tag"></i> ${fmt(p.precio)}</span>
        <span class="badge badge-gray"><i class="fa-solid fa-barcode"></i> ${p.codigo}</span>
      </div>
      <table>
        <thead><tr><th>Talla</th><th>Color</th><th>Stock</th><th>Cód. corto</th><th>Cód. barras</th>${esAdmin?'<th>Ajustar stock</th>':''}</tr></thead>
        <tbody>
          ${p.variantes.map(v=>`<tr>
            <td><strong>${v.talla}</strong></td>
            <td>${v.color||'—'}</td>
            <td><span class="${v.stock===0?'stock-zero':v.stock<3?'stock-low':'stock-ok'}">${v.stock}</span></td>
            <td>
              ${esAdmin ? `<div style="display:flex;gap:.4rem;align-items:center">
                <input type="text" id="cc-${v.id}" value="${v.codigo_corto||''}" maxlength="4" placeholder="1000" style="width:70px;text-align:center;font-weight:700;font-size:1rem">
                <button class="btn-primary" style="padding:.35rem .6rem" title="Guardar código" onclick="guardarCodigoCorto(${p.id},${v.id})"><i class="fa-solid fa-check"></i></button>
              </div>`
              : `<span class="td-code" style="font-size:1rem;font-weight:700">${v.codigo_corto||'—'}</span>`}
            </td>
            <td><span class="td-code">${v.codigo_barras||'—'}</span></td>
            ${esAdmin?`<td style="display:flex;gap:.4rem;align-items:center">
              <input type="number" id="stock-${v.id}" value="${v.stock}" min="0" style="width:70px">
              <button class="btn-primary" style="padding:.35rem .7rem" onclick="actualizarStock(${p.id},${v.id})"><i class="fa-solid fa-check"></i></button>
            </td>`:''}
          </tr>`).join("")}
        </tbody>
      </table>
    </div>
    <div class="modal-footer">
      <button class="btn-ghost" onclick="cerrarModal()">Cerrar</button>
    </div>
  `);
}

async function guardarCodigoCorto(productoId, varianteId) {
  const val = document.getElementById(`cc-${varianteId}`).value.trim();
  if (!/^\d{4}$/.test(val)) { toast("El código debe ser exactamente 4 dígitos numéricos", "error"); return; }
  try {
    await api("PATCH", `/productos/${productoId}/variantes/${varianteId}/codigo-corto`, { codigo_corto: val });
    toast(`Código ${val} asignado`, "success");
    verProducto(productoId);
  } catch(e) { toast(e.message, "error"); }
}

async function actualizarStock(productoId, varianteId) {
  const val = parseInt(document.getElementById(`stock-${varianteId}`).value);
  if (isNaN(val) || val < 0) { toast("Valor inválido", "error"); return; }
  try {
    await api("PATCH", `/productos/${productoId}/variantes/${varianteId}/stock`, { stock: val });
    toast("Stock actualizado", "success");
    cargarInventario();
    cerrarModal();
  } catch(e) { toast(e.message, "error"); }
}

async function editarPrecio(id, nombre, precioActual) {
  abrirModal(`
    <div class="modal-header">
      <h2><i class="fa-solid fa-pen" style="color:var(--primary)"></i> Editar precio</h2>
      <button class="btn-icon" onclick="cerrarModal()"><i class="fa-solid fa-xmark"></i></button>
    </div>
    <div class="modal-body">
      <p style="color:var(--text-2);margin-bottom:1rem">${nombre}</p>
      <div class="form-field">
        <label>Precio actual</label>
        <input type="text" value="${fmt(precioActual)}" disabled style="background:#f8fafc;color:var(--text-3)">
      </div>
      <div class="form-field">
        <label>Nuevo precio (COP)</label>
        <input type="number" id="nuevo-precio-val" placeholder="Ej: 115000" value="${precioActual}">
      </div>
    </div>
    <div class="modal-footer">
      <button class="btn-ghost" onclick="cerrarModal()">Cancelar</button>
      <button class="btn-primary" onclick="guardarPrecio(${id})"><i class="fa-solid fa-check"></i> Guardar</button>
    </div>
  `);
}

async function guardarPrecio(id) {
  const precio = parseFloat(document.getElementById("nuevo-precio-val").value);
  if (isNaN(precio) || precio <= 0) { toast("Precio inválido", "error"); return; }
  try {
    await api("PATCH", `/productos/${id}`, { precio });
    toast("Precio actualizado a " + fmt(precio), "success");
    cargarInventario();
    cerrarModal();
  } catch(e) { toast(e.message, "error"); }
}

function abrirNuevoProducto() {
  abrirModal(`
    <div class="modal-header">
      <h2><i class="fa-solid fa-plus" style="color:var(--primary)"></i> Nuevo producto</h2>
      <button class="btn-icon" onclick="cerrarModal()"><i class="fa-solid fa-xmark"></i></button>
    </div>
    <div class="modal-body">
      <div class="form-row">
        <div class="form-field" style="grid-column:1/-1">
          <label>Nombre del producto</label>
          <input id="np-nombre" placeholder="Ej: Jean Nacional Desgastado">
        </div>
      </div>
      <div class="form-row">
        <div class="form-field">
          <label>Categoría</label>
          <select id="np-categoria">
            ${Object.entries(CATEGORIAS).map(([v,l])=>`<option value="${v}">${l}</option>`).join("")}
          </select>
        </div>
        <div class="form-field">
          <label>Precio (COP)</label>
          <input id="np-precio" type="number" placeholder="110000">
        </div>
      </div>
      <div class="form-row">
        <div class="form-field">
          <label>Tallas <span style="color:var(--text-3)">(separadas por coma)</span></label>
          <input id="np-tallas" placeholder="28,30,32,34,36,38,40,42">
        </div>
        <div class="form-field">
          <label>Color <span style="color:var(--text-3)">(opcional)</span></label>
          <input id="np-color" placeholder="Azul">
        </div>
      </div>
      <div class="form-row">
        <div class="form-field">
          <label>Stock inicial por talla</label>
          <input id="np-stock" type="number" value="0" min="0">
        </div>
        <div class="form-field">
          <label>Descripción <span style="color:var(--text-3)">(opcional)</span></label>
          <input id="np-desc" placeholder="">
        </div>
      </div>
    </div>
    <div class="modal-footer">
      <button class="btn-ghost" onclick="cerrarModal()">Cancelar</button>
      <button class="btn-primary" onclick="guardarNuevoProducto()"><i class="fa-solid fa-floppy-disk"></i> Guardar producto</button>
    </div>
  `);
}

async function guardarNuevoProducto() {
  const nombre      = document.getElementById("np-nombre").value.trim();
  const categoria   = document.getElementById("np-categoria").value;
  const precio      = parseFloat(document.getElementById("np-precio").value);
  const descripcion = document.getElementById("np-desc").value.trim();
  const tallasRaw   = document.getElementById("np-tallas").value;
  const color       = document.getElementById("np-color").value.trim() || null;
  const stock       = parseInt(document.getElementById("np-stock").value) || 0;

  if (!nombre || !precio) { toast("Nombre y precio son obligatorios", "error"); return; }
  const tallas = tallasRaw ? tallasRaw.split(",").map(t=>t.trim()).filter(Boolean) : ["Única"];

  try {
    await api("POST", "/productos/", {
      nombre, categoria, precio, descripcion: descripcion||null,
      variantes: tallas.map(t => ({ talla: t, color, stock }))
    });
    toast("Producto creado exitosamente", "success");
    cerrarModal();
    cargarInventario();
  } catch(e) { toast(e.message, "error"); }
}

// ─── Ventas ──────────────────────────────────────────────────────────────────
async function cargarResumenVentas() {
  try {
    const r = await api("GET", "/ventas/reportes/resumen");
    if (!r) return;
    document.getElementById("v-stat-count").textContent    = r.total_ventas;
    document.getElementById("v-stat-ingresos").textContent = fmt(r.total_ingresos);
    document.getElementById("v-stat-top").textContent      = r.top_productos[0]?.nombre || "—";
  } catch(e) {}
}

async function cargarVentas() {
  const desde = document.getElementById("v-desde").value;
  const hasta = document.getElementById("v-hasta").value;
  let url = "/ventas/?";
  if (desde) url += `desde=${desde}&`;
  if (hasta) url += `hasta=${hasta}`;

  const tbody = document.getElementById("ventas-body");
  tbody.innerHTML = `<tr><td colspan="6"><div class="loading"><div class="spinner"></div> Cargando...</div></td></tr>`;

  const ventas = await api("GET", url);
  if (!ventas) return;

  if (!ventas.length) {
    tbody.innerHTML = `<tr><td colspan="6"><div class="empty-state"><i class="fa-solid fa-receipt"></i><p>No hay ventas en este período</p></div></td></tr>`;
    return;
  }

  tbody.innerHTML = ventas.map(v => `
    <tr>
      <td><span class="td-code">#${v.id}</span></td>
      <td style="color:var(--text-2);font-size:.85rem">${fmtDate(v.creado_en)}</td>
      <td>
        <div style="display:flex;align-items:center;gap:.5rem">
          <div style="width:26px;height:26px;border-radius:50%;background:${avatarColor(v.vendedor)};display:grid;place-items:center;color:#fff;font-size:.7rem;font-weight:700">${avatarLetter(v.vendedor)}</div>
          ${v.vendedor}
        </div>
      </td>
      <td><span class="badge badge-gray">${v.cantidad_items} ud.</span></td>
      <td><strong>${fmt(v.total)}</strong></td>
      <td><button class="btn-icon" title="Ver detalle" onclick="verVenta(${v.id})"><i class="fa-solid fa-eye"></i></button></td>
    </tr>`).join("");
}

function limpiarFiltrosVentas() {
  document.getElementById("v-desde").value = "";
  document.getElementById("v-hasta").value = "";
  cargarVentas();
}

async function verVenta(id) {
  const v = await api("GET", `/ventas/${id}`);
  if (!v) return;
  abrirModal(`
    <div class="modal-header">
      <h2><i class="fa-solid fa-receipt" style="color:var(--primary)"></i> Venta #${v.id}</h2>
      <button class="btn-icon" onclick="cerrarModal()"><i class="fa-solid fa-xmark"></i></button>
    </div>
    <div class="modal-body">
      <div style="display:flex;gap:.6rem;margin-bottom:1.25rem;flex-wrap:wrap">
        <span class="badge badge-gray"><i class="fa-regular fa-clock"></i> ${fmtDate(v.creado_en)}</span>
        <span class="badge badge-blue"><i class="fa-solid fa-user"></i> ${v.vendedor}</span>
      </div>
      <div class="ticket">
        <table>
          <thead><tr><th>Producto</th><th>Talla</th><th>Cant</th><th>P. unitario</th><th>Subtotal</th></tr></thead>
          <tbody>
            ${v.items.map(i=>`<tr>
              <td>${i.nombre}</td>
              <td>${i.talla}${i.color?' '+i.color:''}</td>
              <td>${i.cantidad}</td>
              <td>${fmt(i.precio_unitario)}</td>
              <td><strong>${fmt(i.subtotal)}</strong></td>
            </tr>`).join("")}
          </tbody>
        </table>
        <div class="ticket-total">
          <span>Total</span><span>${fmt(v.total)}</span>
        </div>
      </div>
    </div>
    <div class="modal-footer">
      <button class="btn-ghost" onclick="cerrarModal()">Cerrar</button>
    </div>
  `);
}

// ─── Usuarios ────────────────────────────────────────────────────────────────
async function cargarUsuarios() {
  const usuarios = await api("GET", "/auth/usuarios");
  if (!usuarios) return;
  document.getElementById("usuarios-body").innerHTML = usuarios.map(u => `
    <tr>
      <td>
        <div style="display:flex;align-items:center;gap:.7rem">
          <div class="user-avatar-cell" style="background:${avatarColor(u.nombre)}">${avatarLetter(u.nombre)}</div>
          <strong>${u.nombre}</strong>
        </div>
      </td>
      <td style="color:var(--text-2)">${u.email}</td>
      <td><span class="badge ${u.rol==='admin'?'badge-blue':'badge-gray'}">${u.rol}</span></td>
      <td><span class="badge ${u.activo?'badge-green':'badge-red'}">${u.activo?'Activo':'Inactivo'}</span></td>
      <td>
        ${u.id !== usuarioActual.id && u.activo
          ? `<button class="btn-danger" style="padding:.35rem .7rem;font-size:.8rem" onclick="desactivarUsuario(${u.id})"><i class="fa-solid fa-ban"></i> Desactivar</button>`
          : ''}
      </td>
    </tr>`).join("");
}

function abrirNuevoUsuario() {
  abrirModal(`
    <div class="modal-header">
      <h2><i class="fa-solid fa-user-plus" style="color:var(--primary)"></i> Nuevo usuario</h2>
      <button class="btn-icon" onclick="cerrarModal()"><i class="fa-solid fa-xmark"></i></button>
    </div>
    <div class="modal-body">
      <div class="form-row">
        <div class="form-field" style="grid-column:1/-1">
          <label>Nombre completo</label>
          <input id="nuevo-nombre-m" placeholder="Ej: María González">
        </div>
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
          <option value="vendedor">Vendedor — solo puede vender y consultar</option>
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

async function crearUsuario() {
  const nombre = document.getElementById("nuevo-nombre-m").value.trim();
  const email  = document.getElementById("nuevo-email-m").value.trim();
  const pass   = document.getElementById("nuevo-pass-m").value;
  const rol    = document.getElementById("nuevo-rol-m").value;
  if (!nombre || !email || !pass) { toast("Completa todos los campos", "error"); return; }
  try {
    await api("POST", "/auth/usuarios", { nombre, email, password: pass, rol });
    toast("Usuario creado exitosamente", "success");
    cerrarModal();
    cargarUsuarios();
  } catch(e) { toast(e.message, "error"); }
}

async function desactivarUsuario(id) {
  abrirModal(`
    <div class="modal-header">
      <h2><i class="fa-solid fa-triangle-exclamation" style="color:var(--warning)"></i> Confirmar</h2>
      <button class="btn-icon" onclick="cerrarModal()"><i class="fa-solid fa-xmark"></i></button>
    </div>
    <div class="modal-body">
      <p>¿Estás seguro de que quieres desactivar este usuario? No podrá iniciar sesión.</p>
    </div>
    <div class="modal-footer">
      <button class="btn-ghost" onclick="cerrarModal()">Cancelar</button>
      <button class="btn-danger" onclick="confirmarDesactivar(${id})"><i class="fa-solid fa-ban"></i> Desactivar</button>
    </div>
  `);
}

async function confirmarDesactivar(id) {
  cerrarModal();
  await api("DELETE", `/auth/usuarios/${id}`);
  toast("Usuario desactivado", "info");
  cargarUsuarios();
}

// ─── Modal ───────────────────────────────────────────────────────────────────
function abrirModal(html) {
  document.getElementById("modal-content").innerHTML = html;
  document.getElementById("modal-bg").classList.add("open");
}

function cerrarModal() {
  document.getElementById("modal-bg").classList.remove("open");
}
