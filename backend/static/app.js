// ─── Estado global ───────────────────────────────────────────────────────────
let usuarioActual = null;
let carrito = [];   // [{variante, producto, cantidad}]
let scanTimeout = null;

const CATEGORIAS = {
  jean_importado: "Jean Importado",
  jean_nacional:  "Jean Nacional",
  gorra:          "Gorra",
  zapato:         "Zapato",
  polo:           "Polo",
};

function fmt(n) {
  return "$ " + Number(n).toLocaleString("es-CO");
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
  document.getElementById("login-error").textContent = "";
  const email = document.getElementById("login-email").value;
  const pass  = document.getElementById("login-pass").value;
  try {
    const resp = await api("POST", "/auth/login", { email, password: pass });
    if (!resp) return;
    usuarioActual = resp.usuario;
    mostrarApp();
  } catch(e) {
    document.getElementById("login-error").textContent = e.message;
  }
}

async function hacerLogout() {
  await api("POST", "/auth/logout");
  usuarioActual = null;
  mostrarLogin();
}

function mostrarLogin() {
  document.getElementById("login").style.display = "flex";
  document.getElementById("app").style.display = "none";
}

function mostrarApp() {
  document.getElementById("login").style.display = "none";
  document.getElementById("app").style.display = "block";
  document.getElementById("user-name").textContent = usuarioActual.nombre;
  if (usuarioActual.rol === "admin") {
    document.getElementById("tab-usuarios").style.display = "inline-block";
    document.getElementById("btn-nuevo-producto").style.display = "inline-block";
  } else {
    document.getElementById("tab-usuarios").style.display = "none";
    document.getElementById("btn-nuevo-producto").style.display = "none";
  }
  cambiarTab("caja");
  cargarQuickList();
}

// ─── Tabs ────────────────────────────────────────────────────────────────────
function cambiarTab(tab) {
  document.querySelectorAll(".tab").forEach(b => b.classList.toggle("active", b.dataset.tab === tab));
  document.querySelectorAll("main > section").forEach(s => s.style.display = "none");
  document.getElementById("tab-" + tab).style.display = "";
  if (tab === "inventario") cargarInventario();
  if (tab === "ventas") cargarVentas();
  if (tab === "usuarios") cargarUsuarios();
  if (tab === "caja") document.getElementById("scan-input").focus();
}

// ─── Caja ────────────────────────────────────────────────────────────────────
document.addEventListener("DOMContentLoaded", () => {
  // verificar sesión activa
  api("GET", "/auth/me").then(u => {
    if (u) { usuarioActual = u; mostrarApp(); }
  }).catch(() => {});

  document.getElementById("scan-input").addEventListener("input", e => {
    clearTimeout(scanTimeout);
    const val = e.target.value.trim();
    if (!val) { document.getElementById("scan-results").innerHTML = ""; return; }
    scanTimeout = setTimeout(() => buscarParaCarrito(val), 300);
  });

  document.getElementById("login-pass").addEventListener("keydown", e => {
    if (e.key === "Enter") hacerLogin();
  });
});

async function buscarParaCarrito(q) {
  const results = document.getElementById("scan-results");
  try {
    // intentar por código de barras primero
    const byBarras = await api("GET", "/productos/barras/" + encodeURIComponent(q)).catch(() => null);
    if (byBarras) {
      const variante = byBarras.variantes.find(v => v.codigo_barras === q);
      if (variante) {
        agregarAlCarrito(byBarras, variante);
        document.getElementById("scan-input").value = "";
        results.innerHTML = "";
        return;
      }
    }

    // buscar por nombre
    const lista = await api("GET", `/productos/?q=${encodeURIComponent(q)}`);
    if (!lista || !lista.length) {
      results.innerHTML = `<p class="muted" style="margin-top:.5rem">Sin resultados para "${q}"</p>`;
      return;
    }
    results.innerHTML = lista.map(p => `
      <div class="prod-card" style="margin-top:.5rem">
        <div class="row" style="justify-content:space-between">
          <span><strong>${p.nombre}</strong> <span class="badge">${CATEGORIAS[p.categoria]}</span></span>
          <strong>${fmt(p.precio)}</strong>
        </div>
        <div class="row" style="margin-top:.5rem;gap:.4rem">
          ${p.variantes.map(v => `
            <button class="btn-ghost" onclick="agregarAlCarrito(${JSON.stringify(p).replace(/"/g,"&quot;")}, ${JSON.stringify(v).replace(/"/g,"&quot;")})">
              ${v.talla}${v.color ? ' '+v.color : ''} <span class="muted">(${v.stock})</span>
            </button>`).join("")}
        </div>
      </div>`).join("");
  } catch(e) {
    results.innerHTML = `<p class="error">${e.message}</p>`;
  }
}

function agregarAlCarrito(producto, variante) {
  if (variante.stock <= 0) {
    alert(`Sin stock: ${producto.nombre} talla ${variante.talla}`);
    return;
  }
  const idx = carrito.findIndex(c => c.variante.id === variante.id);
  if (idx >= 0) {
    if (carrito[idx].cantidad >= variante.stock) {
      alert("No hay más stock disponible");
      return;
    }
    carrito[idx].cantidad++;
  } else {
    carrito.push({ producto, variante, cantidad: 1 });
  }
  renderCarrito();
  document.getElementById("scan-input").value = "";
  document.getElementById("scan-results").innerHTML = "";
  document.getElementById("scan-input").focus();
}

function quitarDelCarrito(idx) {
  carrito.splice(idx, 1);
  renderCarrito();
}

function renderCarrito() {
  const el = document.getElementById("cart");
  const total = carrito.reduce((s, c) => s + c.producto.precio * c.cantidad, 0);

  if (!carrito.length) {
    el.innerHTML = `<p class="muted" style="margin-top:1rem">Agrega productos escaneando o buscando.</p>`;
    document.getElementById("cart-total").textContent = "$ 0";
    return;
  }
  el.innerHTML = carrito.map((c, i) => `
    <div class="cart-item">
      <div>
        <strong>${c.producto.nombre}</strong><br>
        <span class="muted">Talla ${c.variante.talla}${c.variante.color ? ' · '+c.variante.color : ''}</span>
      </div>
      <div class="row">
        <button class="btn-ghost" onclick="cambiarCantidad(${i}, -1)">−</button>
        <span>${c.cantidad}</span>
        <button class="btn-ghost" onclick="cambiarCantidad(${i}, 1)">+</button>
        <strong style="min-width:90px;text-align:right">${fmt(c.producto.precio * c.cantidad)}</strong>
        <button class="btn-danger" style="padding:.3rem .7rem" onclick="quitarDelCarrito(${i})">✕</button>
      </div>
    </div>`).join("");

  document.getElementById("cart-total").textContent = "Total: " + fmt(total);
}

function cambiarCantidad(idx, delta) {
  carrito[idx].cantidad = Math.max(1, carrito[idx].cantidad + delta);
  renderCarrito();
}

async function finalizarVenta() {
  if (!carrito.length) { alert("El carrito está vacío"); return; }
  if (!confirm(`¿Cobrar ${fmt(carrito.reduce((s,c)=>s+c.producto.precio*c.cantidad,0))}?`)) return;
  try {
    const resp = await api("POST", "/ventas/", {
      items: carrito.map(c => ({ variante_id: c.variante.id, cantidad: c.cantidad }))
    });
    if (!resp) return;
    carrito = [];
    renderCarrito();
    mostrarTicket(resp);
    cargarQuickList();
  } catch(e) {
    alert("Error al registrar venta: " + e.message);
  }
}

function mostrarTicket(venta) {
  const html = `
    <h2 style="margin-bottom:1rem">✅ Venta registrada #${venta.venta_id}</h2>
    <table>
      <thead><tr><th>Producto</th><th>Talla</th><th>Cant</th><th>Precio</th><th>Subtotal</th></tr></thead>
      <tbody>
        ${venta.items.map(i=>`
          <tr>
            <td>${i.nombre}</td>
            <td>${i.talla}${i.color?' '+i.color:''}</td>
            <td>${i.cantidad}</td>
            <td>${fmt(i.precio_unitario)}</td>
            <td>${fmt(i.subtotal)}</td>
          </tr>`).join("")}
      </tbody>
    </table>
    <p style="font-size:1.3rem;font-weight:bold;text-align:right;margin-top:1rem">Total: ${fmt(venta.total)}</p>
    <button class="btn-primary" style="margin-top:1rem;width:100%" onclick="cerrarModal()">Listo</button>
  `;
  abrirModal(html);
}

async function cargarQuickList() {
  try {
    const productos = await api("GET", "/productos/");
    if (!productos) return;
    const el = document.getElementById("quick-list");
    const hoy = productos.slice(0, 8);
    el.innerHTML = hoy.map(p => `
      <div style="margin-bottom:.5rem">
        <strong>${p.nombre}</strong> — ${fmt(p.precio)}<br>
        <span class="muted">${p.variantes.reduce((s,v)=>s+v.stock,0)} uds en stock</span>
      </div>`).join("");
  } catch(e) {}
}

// ─── Inventario ──────────────────────────────────────────────────────────────
async function cargarInventario() {
  const q = document.getElementById("inv-buscar").value;
  const cat = document.getElementById("inv-categoria").value;
  let url = "/productos/?";
  if (q) url += `q=${encodeURIComponent(q)}&`;
  if (cat) url += `categoria=${cat}`;

  const productos = await api("GET", url);
  if (!productos) return;

  const tbody = document.getElementById("inv-body");
  tbody.innerHTML = productos.map(p => {
    const stockTotal = p.variantes.reduce((s, v) => s + v.stock, 0);
    return `<tr>
      <td><code>${p.codigo}</code></td>
      <td>${p.nombre}</td>
      <td><span class="badge">${CATEGORIAS[p.categoria]}</span></td>
      <td><strong>${fmt(p.precio)}</strong></td>
      <td class="${stockTotal < 5 ? 'stock-low' : ''}">${stockTotal}</td>
      <td>
        <button class="btn-ghost" onclick="verProducto(${p.id})">Ver</button>
        ${usuarioActual?.rol === 'admin' ? `<button class="btn-ghost" onclick="editarPrecio(${p.id}, '${p.nombre}', ${p.precio})">Precio</button>` : ''}
      </td>
    </tr>`;
  }).join("");
}

async function verProducto(id) {
  const p = await api("GET", `/productos/${id}`);
  if (!p) return;
  const html = `
    <h2>${p.nombre}</h2>
    <p class="muted" style="margin-bottom:1rem">${CATEGORIAS[p.categoria]} · <strong>${fmt(p.precio)}</strong> · Código: ${p.codigo}</p>
    <table>
      <thead><tr><th>Talla</th><th>Color</th><th>Stock</th><th>Código de barras</th>${usuarioActual?.rol==='admin'?'<th></th>':''}</tr></thead>
      <tbody>
        ${p.variantes.map(v=>`<tr>
          <td>${v.talla}</td>
          <td>${v.color||'—'}</td>
          <td class="${v.stock<3?'stock-low':''}">${v.stock}</td>
          <td><code>${v.codigo_barras||'—'}</code></td>
          ${usuarioActual?.rol==='admin'?`<td>
            <input class="add-stock" type="number" id="stock-${v.id}" value="${v.stock}" min="0">
            <button class="btn-ghost" onclick="actualizarStock(${p.id},${v.id})">OK</button>
          </td>`:''}
        </tr>`).join("")}
      </tbody>
    </table>
    <button class="btn-ghost" style="margin-top:1rem" onclick="cerrarModal()">Cerrar</button>
  `;
  abrirModal(html);
}

async function actualizarStock(productoId, varianteId) {
  const val = parseInt(document.getElementById(`stock-${varianteId}`).value);
  if (isNaN(val) || val < 0) { alert("Valor inválido"); return; }
  try {
    await api("PATCH", `/productos/${productoId}/variantes/${varianteId}/stock`, { stock: val });
    cargarInventario();
    cerrarModal();
  } catch(e) { alert(e.message); }
}

async function editarPrecio(id, nombre, precioActual) {
  const nuevo = prompt(`Nuevo precio para "${nombre}"\nActual: ${fmt(precioActual)}\n\nIngresa el nuevo precio (solo el número):`);
  if (nuevo === null) return;
  const precio = parseFloat(nuevo.replace(/[.,]/g, match => match === '.' ? '.' : ''));
  if (isNaN(precio) || precio <= 0) { alert("Precio inválido"); return; }
  try {
    await api("PATCH", `/productos/${id}`, { precio });
    cargarInventario();
    alert("Precio actualizado a " + fmt(precio));
  } catch(e) { alert(e.message); }
}

function abrirNuevoProducto() {
  const html = `
    <h2>Nuevo producto</h2>
    <label>Nombre</label><input id="np-nombre" placeholder="Ej: Jean Nacional Desgastado">
    <label>Categoría</label>
    <select id="np-categoria">
      ${Object.entries(CATEGORIAS).map(([v,l])=>`<option value="${v}">${l}</option>`).join("")}
    </select>
    <label>Precio</label><input id="np-precio" type="number" placeholder="110000">
    <label>Descripción (opcional)</label><input id="np-desc" placeholder="">
    <label>Tallas (separadas por coma)</label>
    <input id="np-tallas" placeholder="28,30,32,34,36,38,40,42">
    <label>Color (opcional, mismo para todas las tallas)</label>
    <input id="np-color" placeholder="Azul">
    <label>Stock inicial por talla</label>
    <input id="np-stock" type="number" value="0">
    <div class="row" style="margin-top:1rem">
      <button class="btn-primary" onclick="guardarNuevoProducto()">Guardar</button>
      <button class="btn-ghost" onclick="cerrarModal()">Cancelar</button>
    </div>
  `;
  abrirModal(html);
}

async function guardarNuevoProducto() {
  const nombre = document.getElementById("np-nombre").value.trim();
  const categoria = document.getElementById("np-categoria").value;
  const precio = parseFloat(document.getElementById("np-precio").value);
  const descripcion = document.getElementById("np-desc").value.trim();
  const tallasRaw = document.getElementById("np-tallas").value;
  const color = document.getElementById("np-color").value.trim() || null;
  const stock = parseInt(document.getElementById("np-stock").value) || 0;

  if (!nombre || !precio) { alert("Nombre y precio son obligatorios"); return; }
  const tallas = tallasRaw ? tallasRaw.split(",").map(t=>t.trim()).filter(Boolean) : ["Única"];

  try {
    await api("POST", "/productos/", {
      nombre, categoria, precio, descripcion: descripcion||null,
      variantes: tallas.map(t => ({ talla: t, color, stock }))
    });
    cerrarModal();
    cargarInventario();
  } catch(e) { alert(e.message); }
}

// ─── Ventas ──────────────────────────────────────────────────────────────────
async function cargarVentas() {
  const ventas = await api("GET", "/ventas/");
  if (!ventas) return;
  document.getElementById("ventas-body").innerHTML = ventas.map(v => `
    <tr>
      <td>#${v.id}</td>
      <td>${new Date(v.creado_en).toLocaleString("es-CO")}</td>
      <td>${v.vendedor}</td>
      <td>${v.cantidad_items} ud.</td>
      <td><strong>${fmt(v.total)}</strong></td>
      <td><button class="btn-ghost" onclick="verVenta(${v.id})">Ver</button></td>
    </tr>`).join("");
}

async function verVenta(id) {
  const v = await api("GET", `/ventas/${id}`);
  if (!v) return;
  abrirModal(`
    <h2>Venta #${v.id}</h2>
    <p class="muted">${new Date(v.creado_en).toLocaleString("es-CO")} · ${v.vendedor}</p>
    <table style="margin-top:1rem">
      <thead><tr><th>Producto</th><th>Talla</th><th>Cant</th><th>P. unitario</th><th>Subtotal</th></tr></thead>
      <tbody>
        ${v.items.map(i=>`<tr>
          <td>${i.nombre}</td>
          <td>${i.talla}${i.color?' '+i.color:''}</td>
          <td>${i.cantidad}</td>
          <td>${fmt(i.precio_unitario)}</td>
          <td>${fmt(i.subtotal)}</td>
        </tr>`).join("")}
      </tbody>
    </table>
    <p style="font-size:1.2rem;font-weight:bold;text-align:right;margin-top:1rem">Total: ${fmt(v.total)}</p>
    <button class="btn-ghost" style="margin-top:1rem" onclick="cerrarModal()">Cerrar</button>
  `);
}

// ─── Usuarios ────────────────────────────────────────────────────────────────
async function cargarUsuarios() {
  const usuarios = await api("GET", "/auth/usuarios");
  if (!usuarios) return;
  document.getElementById("usuarios-body").innerHTML = usuarios.map(u => `
    <tr>
      <td>${u.nombre}</td>
      <td>${u.email}</td>
      <td><span class="badge">${u.rol}</span></td>
      <td>${u.activo ? '✅ Activo' : '❌ Inactivo'}</td>
      <td>${u.id !== usuarioActual.id && u.activo ? `<button class="btn-danger" onclick="desactivarUsuario(${u.id})">Desactivar</button>` : ''}</td>
    </tr>`).join("");
}

async function crearUsuario() {
  const nombre = document.getElementById("nuevo-nombre").value.trim();
  const email  = document.getElementById("nuevo-email").value.trim();
  const pass   = document.getElementById("nuevo-pass").value;
  const rol    = document.getElementById("nuevo-rol").value;
  if (!nombre || !email || !pass) { alert("Completa todos los campos"); return; }
  try {
    await api("POST", "/auth/usuarios", { nombre, email, password: pass, rol });
    cargarUsuarios();
    document.getElementById("nuevo-nombre").value = "";
    document.getElementById("nuevo-email").value = "";
    document.getElementById("nuevo-pass").value = "";
  } catch(e) { alert(e.message); }
}

async function desactivarUsuario(id) {
  if (!confirm("¿Desactivar este usuario?")) return;
  await api("DELETE", `/auth/usuarios/${id}`);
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
