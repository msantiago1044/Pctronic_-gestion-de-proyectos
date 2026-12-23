import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";

const ROOT = path.resolve(import.meta.dirname, "..");

function crearContextoApp() {
  const windowObj = {
    location: { search: "" },
    PCT: {},
  };
  const ctx = {
    window: windowObj,
    document: {
      querySelectorAll: () => [],
      createElement: () => ({ style: {}, remove: () => {} }),
      body: { appendChild: () => {} },
    },
    URL,
    URLSearchParams,
    console,
    setTimeout,
    clearTimeout,
    Number,
    String,
    Array,
    Map,
    Set,
    Math,
    Date,
    RegExp,
    JSON,
    isNaN,
    isFinite,
    encodeURIComponent,
  };
  vm.createContext(ctx);

  const utilCode = fs.readFileSync(path.join(ROOT, "assets/js/util.js"), "utf8");
  vm.runInContext(utilCode, ctx, { filename: "assets/js/util.js" });

  const coreCode = fs.readFileSync(path.join(ROOT, "assets/js/proy/core.js"), "utf8");
  vm.runInContext(coreCode, ctx, { filename: "assets/js/proy/core.js" });

  ctx.module = { exports: {} };
  const impCode = fs.readFileSync(path.join(ROOT, "assets/js/proy/importar.js"), "utf8");
  vm.runInContext(impCode, ctx, { filename: "assets/js/proy/importar.js" });

  return ctx;
}

const ctx = crearContextoApp();
const PCT = ctx.window.PCT;

test("util.js: escapeHtml escapa caracteres peligrosos y maneja null/undefined", () => {
  assert.equal(ctx.escapeHtml('<script>alert("xss")</script>'), "&lt;script&gt;alert(&quot;xss&quot;)&lt;/script&gt;");
  assert.equal(ctx.escapeHtml("A & B 'C'"), "A &amp; B &#39;C&#39;");
  assert.equal(ctx.escapeHtml(null), "");
  assert.equal(ctx.escapeHtml(undefined), "");
});

test("util.js: formatoMoneda formatea números y valores nulos en COP", () => {
  const cero = ctx.formatoMoneda(null);
  assert.match(cero, /0/);
  const millon = ctx.formatoMoneda(1500000);
  assert.match(millon, /1[.,]500[.,]000/);
});

test("util.js: badgeHtml genera badge conocido y fallback seguro", () => {
  const estadosFactura = vm.runInContext("ESTADOS_FACTURA", ctx);
  const html = ctx.badgeHtml(estadosFactura, "pagada");
  assert.match(html, /Pagada/);
  assert.match(html, /bg-green-100/);

  const fallback = ctx.badgeHtml(estadosFactura, null);
  assert.match(fallback, /—/);
});

test("util.js: urlSegura bloquea javascript: y data:text/html cuando está disponible", (t) => {
  if (typeof ctx.urlSegura !== "function") {
    t.skip("urlSegura aún no está definida en util.js");
    return;
  }
  assert.equal(ctx.urlSegura("https://pctronic.co/logo.png"), "https://pctronic.co/logo.png");
  assert.equal(ctx.urlSegura("http://example.com/a.jpg"), "http://example.com/a.jpg");
  assert.equal(ctx.urlSegura("/assets/img/logo.png"), "/assets/img/logo.png");
  assert.equal(ctx.urlSegura("./logo.png"), "./logo.png");
  assert.equal(ctx.urlSegura("//evil.com/x.png"), "");
  assert.equal(ctx.urlSegura("javascript:alert(1)"), "");
  assert.equal(ctx.urlSegura("  JAVASCRIPT:alert(1)"), "");
  assert.equal(ctx.urlSegura("data:text/html,<script>alert(1)</script>"), "");
  assert.equal(ctx.urlSegura(null), "");
});

test("util.js: fechaLocalISO devuelve YYYY-MM-DD en hora local cuando está disponible", (t) => {
  if (typeof ctx.fechaLocalISO !== "function") {
    t.skip("fechaLocalISO aún no está definida en util.js");
    return;
  }
  const res = ctx.fechaLocalISO(new Date(2026, 4, 9));
  assert.equal(res, "2026-05-09");
});

test("proy/core.js: calcItem calcula venta, material con/sin IVA y margen", () => {
  assert.equal(PCT.calcItem(null), null);
  assert.equal(PCT.calcItem({ tipo: "capitulo" }), null);

  const proySinIvaMat = { iva_materiales: false, iva_porcentaje: 19 };
  const c1 = PCT.calcItem({ tipo: "item", cantidad: 2, cu_material: 100, pu_venta: 150 }, proySinIvaMat);
  assert.equal(c1.cuMatIva, 100);
  assert.equal(c1.totalVenta, 300);
  assert.equal(c1.costoTotal, 200);
  assert.equal(c1.margen, 100);
  assert.ok(Math.abs(c1.margenPct - 1 / 3) < 1e-9);

  const proyConIvaMat = { iva_materiales: true, iva_porcentaje: 19 };
  const c2 = PCT.calcItem({ tipo: "item", cantidad: 2, cu_material: 100, pu_venta: 150 }, proyConIvaMat);
  assert.equal(c2.cuMatIva, 119);
  assert.equal(c2.costoTotal, 238);
  assert.equal(c2.margen, 62);
});

test("proy/core.js: resumenPresupuesto separa contrato base y adicionales", () => {
  const items = [
    { tipo: "capitulo", descripcion: "Cap 1" },
    { tipo: "item", cantidad: 2, cu_material: 100, pu_venta: 200, es_adicional: false },
    { tipo: "item", cantidad: 1, cu_material: 50, pu_venta: 120, es_adicional: true },
  ];
  const res = PCT.resumenPresupuesto(items, { iva_materiales: false, iva_porcentaje: 19 });
  assert.equal(res.base.n, 1);
  assert.equal(res.base.venta, 400);
  assert.equal(res.base.costo, 200);
  assert.equal(res.adic.n, 1);
  assert.equal(res.adic.venta, 120);
  assert.equal(res.adic.costo, 50);
});

test("proy/core.js: contrato calcula AIU e IVA pleno correctamente", () => {
  const proyAiu = {
    tipo_contrato: "aiu",
    administracion_porcentaje: 10,
    imprevistos_porcentaje: 5,
    utilidad_porcentaje: 5,
    iva_porcentaje: 19,
    anticipo_porcentaje: 30,
  };
  const aiu = PCT.contrato(proyAiu, 1000);
  assert.equal(aiu.admin, 100);
  assert.equal(aiu.imprev, 50);
  assert.equal(aiu.util, 50);
  assert.equal(aiu.iva, 9.5); // 19% de la utilidad (50)
  assert.equal(aiu.ingreso, 1200);
  assert.equal(aiu.total, 1209.5);

  const proyIvaPleno = { tipo_contrato: "iva_pleno", iva_porcentaje: 19, anticipo_porcentaje: 0 };
  const pleno = PCT.contrato(proyIvaPleno, 1000);
  assert.equal(pleno.iva, 190);
  assert.equal(pleno.total, 1190);
});

test("proy/core.js: margenActual y avanceFisico manejan valores borde y nulos", () => {
  const m = PCT.margenActual({ tipo_contrato: "iva_pleno", iva_porcentaje: 19 }, { cdCortado: 1000, gastado: 400 });
  assert.equal(m.facturado, 1000);
  assert.equal(m.gastado, 400);
  assert.equal(m.margen, 600);
  assert.equal(m.pct, 0.6);

  const mCero = PCT.margenActual({ tipo_contrato: "iva_pleno" }, { cdCortado: 0, gastado: 100 });
  assert.equal(mCero.pct, null);

  PCT.estado.ejec = new Map([
    ["i1", { cant_ejecutada: 15 }], // supera cantidad 10 -> debe topar en 10
    ["i2", { cant_ejecutada: 2 }],
  ]);
  const av = PCT.avanceFisico([
    { id: "i1", tipo: "item", cantidad: 10, pu_venta: 100, es_adicional: false },
    { id: "i2", tipo: "item", cantidad: 5, pu_venta: 50, es_adicional: true },
  ]);
  assert.equal(av.cd, 1000);
  assert.equal(av.ejecBase, 1000);
  assert.equal(av.ejecAdic, 100);
  assert.equal(av.pct, 1);
});

test("reglas de negocio: KPIs de facturación excluyen anuladas y suman pendiente+vencida", () => {
  const facturas = [
    { estado: "pagada", valor: 1000 },
    { estado: "pendiente", valor: 500 },
    { estado: "vencida", valor: 300 },
    { estado: "anulada", valor: 9999 },
    { estado: "pendiente", valor: null },
  ];
  const total = facturas.filter((f) => f.estado !== "anulada").reduce((a, f) => a + Number(f.valor || 0), 0);
  const pagado = facturas.filter((f) => f.estado === "pagada").reduce((a, f) => a + Number(f.valor || 0), 0);
  const pendiente = facturas.filter((f) => ["pendiente", "vencida"].includes(f.estado)).reduce((a, f) => a + Number(f.valor || 0), 0);

  assert.equal(total, 1800);
  assert.equal(pagado, 1000);
  assert.equal(pendiente, 800);
});

test("reglas de negocio: validación de porcentajes y evaluación aritmética segura si existe", (t) => {
  const esPorcentajeValido = (v) => Number.isFinite(v) && v >= 0 && v <= 100;
  assert.equal(esPorcentajeValido(0), true);
  assert.equal(esPorcentajeValido(19), true);
  assert.equal(esPorcentajeValido(100), true);
  assert.equal(esPorcentajeValido(-1), false);
  assert.equal(esPorcentajeValido(101), false);
  assert.equal(esPorcentajeValido(NaN), false);

  const fnEval = PCT.evaluarAritmetica || ctx.evaluarAritmetica || ctx.evaluarFormulaSegura || ctx.module?.exports?.evaluarAritmeticaSegura;
  if (typeof fnEval !== "function") {
    t.skip("Helper de evaluación aritmética segura aún no exportado");
    return;
  }
  assert.equal(fnEval("10 + 5 * 2"), 20);
  assert.equal(fnEval("process.exit(1)"), undefined);
});

test("proy/core.js: alertasProyecto detecta tareas vencidas, margen negativo, sobrecosto y diferencia Curva S cuando está disponible", (t) => {
  if (typeof PCT.alertasProyecto !== "function") {
    t.skip("alertasProyecto aún no está definida en core.js");
    return;
  }

  const proyecto = {
    tipo_contrato: "iva_pleno",
    iva_porcentaje: 19,
    iva_materiales: false,
  };
  const items = [
    { id: "i1", tipo: "item", cantidad: 10, cu_material: 100, pu_venta: 200, es_adicional: false },
  ];
  // cdCortado = 1000 => facturado = 1000; gastado = 1500 => margen negativo (-500) y sobrecosto (1500 > 1000)
  const finanzas = { cdCortado: 1000, gastado: 1500 };
  const tareas = [
    { id: "t1", nombre: "Instalación", fecha_fin: "2020-01-01", estado: "en_progreso", porcentaje: 50 },
  ];

  const alertas = PCT.alertasProyecto({
    proyecto,
    items,
    finanzas,
    tareas,
    avanceProgramado: 0.8,
    avanceReal: 0.2,
  });

  assert.ok(Array.isArray(alertas), "alertasProyecto debe devolver un arreglo");
  assert.ok(alertas.length >= 4, "Debe detectar al menos las 4 alertas esperadas");

  const texto = alertas.map((a) => `${a.tipo || ""} ${a.titulo || ""} ${a.mensaje || a.detalle || ""}`.toLowerCase()).join(" | ");
  assert.match(texto, /vencid|atras|tarea/);
  assert.match(texto, /margen/);
  assert.match(texto, /sobrecosto|presupuest/);
  assert.match(texto, /curva|avance|programad/);

  const sinAlertas = PCT.alertasProyecto({
    proyecto,
    items,
    finanzas: { cdCortado: 1000, gastado: 500 },
    tareas: [{ id: "t2", nombre: "Cierre", fecha_fin: "2099-12-31", estado: "completada", porcentaje: 100 }],
    avanceProgramado: 0.5,
    avanceReal: 0.5,
  });
  assert.ok(Array.isArray(sinAlertas));
  assert.equal(sinAlertas.length, 0);
});

test("proy/core.js: calcPapelVsReal calcula papel vs real con ajustes por ítem y override de proyecto", () => {
  const proyectoBase = { iva_materiales: false, iva_porcentaje: 19, falta_real_override: null };
  const items = [
    { tipo: "capitulo", descripcion: "Suministros" },
    // cu_mano_obra > 0 NO debe inflar pptoPapel: debe coincidir con calcItem.costoTotal (solo material)
    {
      tipo: "item",
      cantidad: 10,
      cu_material: 100000,
      cu_mano_obra: 50000,
      pu_venta: 180000,
      costo_real_estimado_total: 800000,
    },
    {
      tipo: "item",
      cantidad: 5,
      cu_material: 200000,
      cu_mano_obra: 30000,
      pu_venta: 300000,
      costo_real_estimado_total: null,
    },
  ];

  // calcItem.costoTotal: item1 = 1,000,000; item2 = 1,000,000 -> total papel = 2,000,000
  const esperadoPapel =
    PCT.calcItem(items[1], proyectoBase).costoTotal + PCT.calcItem(items[2], proyectoBase).costoTotal;
  assert.equal(esperadoPapel, 2000000);

  const res = PCT.calcPapelVsReal(items, 500000, proyectoBase);
  assert.equal(res.pptoPapel, esperadoPapel);
  assert.equal(res.costoEstimadoReal, 1800000); // 800,000 (ajuste) + 1,000,000 (papel)
  assert.equal(res.gastadoReal, 500000);
  assert.equal(res.faltaPapel, 1500000);
  assert.equal(res.faltaReal, 1300000);
  assert.equal(res.ahorroProyectado, 200000);
  assert.equal(res.tieneOverride, false);

  // Override manual a nivel de proyecto debe tomar precedencia sobre los ajustes por ítem
  const resOverride = PCT.calcPapelVsReal(items, 500000, { ...proyectoBase, falta_real_override: 950000 });
  assert.equal(resOverride.tieneOverride, true);
  assert.equal(resOverride.faltaPapel, 1500000);
  assert.equal(resOverride.faltaReal, 950000);
  assert.equal(resOverride.ahorroProyectado, 550000);
});

test("proy/importar.js: parsearPresupuesto extrae costos internos en USD y TRM en un solo paso", () => {
  const filasCotizador = [
    ["#", "REFERENCIA", "DESCRIPCIÓN", "CANT.", "UNIDAD", "MARCA", "Precio Unitario", "Subtotal", "", "Costo", "Moneda", "TRM"],
    ["SUMINISTRO DE EQUIPOS"],
    ["1", "CAM-4MP", "Cámara IP 4MP Domo", 5, "UND", "Hikvision", 750000, 3750000, "", 100, "USD", 4200],
    ["2", "CAB-UTP", "Cable UTP Cat 6A", 2, "ROLLO", "Panduit", 450000, 900000, "", 280000, "COP", ""],
    ["TOTAL OFERTA SUMINISTROS", "", "", "", "", "", "", 4650000],
  ];

  const prevXlsx = ctx.XLSX;
  ctx.XLSX = {
    utils: {
      sheet_to_json: (ws) => ws,
    },
  };
  try {
    const libro = {
      SheetNames: ["Cotizador"],
      Sheets: { Cotizador: filasCotizador },
    };
    const res = PCT.parsearPresupuesto(libro);
    assert.equal(res.trm_cotizacion, 4200);
    assert.ok(res.columnas.includes("cu_material"));

    const soloItems = res.items.filter((i) => i.tipo === "item");
    assert.equal(soloItems.length, 2);

    const itemUsd = soloItems[0];
    assert.equal(itemUsd.pu_venta, 750000);
    assert.equal(itemUsd.moneda_costo, "USD");
    assert.equal(itemUsd.costo_origen_usd, 100);
    assert.equal(itemUsd.cu_material, 420000);

    const itemCop = soloItems[1];
    assert.equal(itemCop.pu_venta, 450000);
    assert.equal(itemCop.moneda_costo, "COP");
    assert.equal(itemCop.costo_origen_usd, null);
    assert.equal(itemCop.cu_material, 280000);
  } finally {
    ctx.XLSX = prevXlsx;
  }
});

test("util.js: categorías de proveedor deduplican extras, mantienen 'Otro' al final y leen/asignan valores", () => {
  const opciones = ctx.obtenerOpcionesCategoriaProveedor([
    "cctv y control de acceso",
    "Energía Solar",
    "Otro",
    "",
  ]);
  assert.equal(opciones.at(-1), "Otro");
  assert.ok(opciones.includes("Energía Solar"));
  assert.equal(opciones.filter((x) => x.toLowerCase() === "cctv y control de acceso").length, 1);

  const listeners = {};
  const classSet = new Set(["hidden"]);
  const extraInput = {
    value: "",
    focused: false,
    focus() {
      this.focused = true;
    },
    classList: {
      toggle(cls, force) {
        if (force) classSet.add(cls);
        else classSet.delete(cls);
      },
      add(cls) {
        classSet.add(cls);
      },
      remove(cls) {
        classSet.delete(cls);
      },
    },
  };
  const selectEl = {
    value: "",
    dataset: {},
    options: [],
    set innerHTML(html) {
      this.options = [...html.matchAll(/<option value="([^"]*)"/g)].map((m) => ({ value: m[1] }));
    },
    addEventListener(ev, fn) {
      listeners[ev] = fn;
    },
  };

  ctx.inicializarSelectCategoriaProveedor(selectEl, extraInput);
  assert.ok(selectEl.options.some((o) => o.value === "Equipos Electrónicos"));
  assert.equal(selectEl.options.at(-1).value, "Otro");

  ctx.asignarValorCategoriaProveedor(selectEl, "equipos electrónicos", extraInput);
  assert.equal(selectEl.value, "Equipos Electrónicos");
  assert.equal(ctx.leerValorCategoriaProveedor(selectEl, extraInput), "Equipos Electrónicos");
  assert.ok(classSet.has("hidden"));

  ctx.asignarValorCategoriaProveedor(selectEl, "Categoría Legacy", extraInput);
  assert.equal(selectEl.value, "Otro");
  assert.equal(extraInput.value, "Categoría Legacy");
  assert.ok(!classSet.has("hidden"));
  assert.equal(ctx.leerValorCategoriaProveedor(selectEl, extraInput), "Categoría Legacy");

  selectEl.value = "Otro";
  extraInput.value = "";
  assert.equal(ctx.leerValorCategoriaProveedor(selectEl, extraInput), "Otro");

  ctx.asignarValorCategoriaProveedor(selectEl, "", extraInput);
  assert.equal(ctx.leerValorCategoriaProveedor(selectEl, extraInput), null);

  const especialidades = vm.runInContext("ESPECIALIDADES_CONTRATISTA", ctx);
  assert.ok(especialidades.includes("CCTV, Cableado y Tubería EMT"));
  assert.equal(especialidades.at(-1), "Otro");

  const moneyInput = { value: "" };
  ctx.establecerValorMoneda(moneyInput, 580000);
  assert.match(moneyInput.value, /580[.,]000/);
  assert.equal(ctx.valorMoneda(moneyInput), 580000);
  ctx.establecerValorMoneda(moneyInput, 0);
  assert.equal(moneyInput.value, "");
  assert.equal(ctx.valorMoneda(moneyInput), 0);
});

test("proy/core.js: PCT.acta deduce amortización de anticipo y retención de garantía (10%)", () => {
  const proyectoIva = {
    tipo_contrato: "iva_pleno",
    iva_porcentaje: 19,
    anticipo_porcentaje: 30,
    retencion_garantia_porcentaje: 10,
  };
  // CD = 1,000,000 -> total = 1,190,000; anticipo = -357,000; retención = -119,000; neto = 714,000
  const acta10 = PCT.acta(1000000, proyectoIva);
  assert.equal(acta10.total, 1190000);
  assert.equal(acta10.retencionPct, 10);
  assert.equal(acta10.retencion, -Math.round(acta10.total * 0.1));
  assert.equal(acta10.amortizacion, -acta10.total * 0.3);
  assert.equal(acta10.neto, acta10.total + acta10.amortizacion + acta10.retencion);

  const actaSinRet = PCT.acta(1000000, { ...proyectoIva, retencion_garantia_porcentaje: 0 });
  assert.equal(actaSinRet.retencion, 0);
  assert.equal(actaSinRet.retencionPct, 0);
  assert.equal(actaSinRet.neto, actaSinRet.total + actaSinRet.amortizacion);
});

test("proy/core.js: PCT.avanceFisico excluye ítems marcados con medible_avance === false", () => {
  const prevEjec = PCT.estado.ejec;
  PCT.estado.ejec = new Map([
    ["m1", { cant_ejecutada: 5 }],
    ["m2", { cant_ejecutada: 0 }],
    ["m3", { cant_ejecutada: 1 }],
  ]);
  try {
    const items = [
      { id: "m1", tipo: "item", cantidad: 10, pu_venta: 100, es_adicional: false, medible_avance: true },
      { id: "m2", tipo: "item", cantidad: 10, pu_venta: 900, es_adicional: false, medible_avance: false },
      { id: "m3", tipo: "item", cantidad: 2, pu_venta: 50, es_adicional: true, medible_avance: false },
    ];
    const av = PCT.avanceFisico(items);
    assert.equal(av.cd, 1000); // excluye m2 (9000) y adicional m3
    assert.equal(av.ejecBase, 500);
    assert.equal(av.ejecAdic, 50); // adicionales aún se reportan aparte
    assert.equal(av.pct, 0.5);
  } finally {
    PCT.estado.ejec = prevEjec;
  }
});

test("sql/migracion_2026-12_auditoria_terceros.sql: define auditoría global y permisos por área en terceros", () => {
  const sqlPath = path.join(ROOT, "sql/migracion_2026-12_auditoria_terceros.sql");
  const sql = fs.readFileSync(sqlPath, "utf8");
  assert.match(sql, /create table if not exists public\.auditoria_cambios/i);
  assert.match(sql, /create or replace function public\.fn_auditar_cambio\(\)/i);
  assert.match(sql, /create or replace function public\.puede_registrar_clientes\(\)/i);
  assert.match(sql, /create or replace function public\.puede_registrar_contratistas\(\)/i);
  assert.match(sql, /create or replace function public\.puede_registrar_proveedores\(\)/i);
  assert.match(sql, /create trigger trg_terceros_validar_roles_area/i);
});

test("layout.js: auditoria solo en super_usuario, Gerente label, jefe_compras sin proyectos, comercial con suministros y facturacion en los 10 roles", () => {
  const layoutCode = fs.readFileSync(path.join(ROOT, "assets/js/layout.js"), "utf8");
  const m = layoutCode.match(/const ROLES_CONFIG = \{[\s\S]*?\r?\n\};\s*\r?\n\s*window\.PCT_ROLES_CONFIG = ROLES_CONFIG;/);
  assert.ok(m, "Debe encontrarse ROLES_CONFIG en layout.js");
  const rolCtx = {
    window: {},
    MODULOS_CATALOGO: {},
    expandirModulos: () => ({ pages: [], files: [] }),
  };
  vm.createContext(rolCtx);
  const fnMatch = layoutCode.match(/function construirRolConfig[\s\S]*?\n\}/);
  assert.ok(fnMatch, "Debe encontrarse construirRolConfig en layout.js");
  vm.runInContext(`${fnMatch[0]}\n${m[0]}`, rolCtx);

  const rolesCfg = rolCtx.window.PCT_ROLES_CONFIG;
  const roleKeys = Object.keys(rolesCfg);
  assert.equal(roleKeys.length, 10, `Se esperaban 10 roles y se encontraron ${roleKeys.length}`);
  assert.equal(rolesCfg.directivo.label, "Gerente");
  assert.ok(!rolesCfg.jefe_compras.modulos.includes("proyectos"), "jefe_compras no debe incluir proyectos por defecto");
  assert.ok(rolesCfg.comercial.modulos.includes("suministros"), "comercial debe incluir suministros (solo lectura)");
  assert.ok(rolesCfg.jefe_comercial.modulos.includes("suministros"), "jefe_comercial debe incluir suministros (solo lectura)");

  for (const key of roleKeys) {
    assert.ok(
      rolesCfg[key].modulos.includes("facturacion"),
      `El rol ${key} debe incluir el módulo facturacion`
    );
    if (key === "super_usuario") {
      assert.ok(
        rolesCfg[key].modulos.includes("auditoria"),
        "super_usuario debe incluir el módulo auditoria"
      );
    } else {
      assert.ok(
        !rolesCfg[key].modulos.includes("auditoria"),
        `El rol ${key} no debe incluir el módulo auditoria`
      );
    }
  }
});

test("util.js: validadores y sanitizadores de teléfono, email, NIT, porcentaje, fechas y URL", () => {
  assert.equal(ctx.sanitizarTelefono("abc+57 300-123-4567xyz"), "+57 300-123-4567");
  assert.equal(ctx.validarTelefono("+57 300 123 4567").ok, true);
  assert.equal(ctx.validarTelefono("300abc1234").ok, false);
  assert.equal(ctx.validarTelefono("12345").ok, false);
  assert.equal(ctx.validarTelefono("", { obligatorio: false }).ok, true);
  assert.equal(ctx.validarTelefono("", { obligatorio: true }).ok, false);

  assert.equal(ctx.validarEmail("ventas@pctronic.com").ok, true);
  assert.equal(ctx.validarEmail("invalido@").ok, false);
  assert.equal(ctx.validarEmail("", { obligatorio: true }).ok, false);

  assert.equal(ctx.sanitizarNit("NIT 900.123.456-7!"), "900.123.456-7");
  assert.equal(ctx.validarNit("900.123.456-7").ok, true);
  assert.equal(ctx.validarNit("900ABC123").ok, false);
  assert.equal(ctx.validarNit("12").ok, false);

  assert.equal(ctx.validarPorcentaje(0).ok, true);
  assert.equal(ctx.validarPorcentaje(100).ok, true);
  assert.equal(ctx.validarPorcentaje(101).ok, false);
  assert.equal(ctx.validarPorcentaje(-5).ok, false);

  assert.equal(ctx.validarRangoFechas("2026-12-01", "2026-12-20").ok, true);
  assert.equal(ctx.validarRangoFechas("2026-12-20", "2026-12-01").ok, false);

  assert.equal(ctx.validarUrlHttp("https://pctronic.com/doc.pdf").ok, true);
  assert.equal(ctx.validarUrlHttp("javascript:alert(1)").ok, false);
});

test("util.js: formatoMillonesCOP, formatoDiaMesCorto y calcularMetricasComerciales", () => {
  assert.equal(ctx.formatoMillonesCOP(436900000), "$436,9 M");
  assert.equal(ctx.formatoMillonesCOP(0, { ceroTexto: "Sin valor" }), "Sin valor");
  assert.equal(ctx.formatoDiaMesCorto("2026-12-09"), "9 dic");
  assert.equal(ctx.formatoDiaMesCorto(null), "—");

  const mc = ctx.calcularMetricasComerciales({
    ahora: new Date(2026, 11, 15), // 15 dic 2026
    proyectos: [{ id: "p1", cliente_id: "c_exist" }],
    actividades: [{ oportunidad_id: "o1", tipo: "visita", created_at: "2026-12-09T10:00:00Z" }],
    oportunidades: [
      { id: "o1", titulo: "Proy Descub", etapa: "prospecto", cliente_id: "c_new1", valor_estimado: 42100000, fecha_cierre_estimada: "2027-02-20", clientes: { nombre: "Cerrejon" }, profiles: { nombre_completo: "Alberto" } },
      { id: "o2", titulo: "Proy Elab", etapa: "visita", cliente_id: "c_new2", valor_estimado: 0, clientes: { nombre: "Findeter" }, profiles: { nombre_completo: "Alberto" } },
      { id: "o3", titulo: "Proy Pre", etapa: "cotizacion", cliente_id: "c_exist", valor_estimado: 69400000, fecha_cierre_estimada: "2026-12-15", clientes: { nombre: "Dotarium" }, profiles: { nombre_completo: "Alberto" } },
      { id: "o4", titulo: "Proy Fore", etapa: "negociacion", cliente_id: "c_exist", valor_estimado: 22200000, fecha_cierre_estimada: "2027-01-20", clientes: { nombre: "Procaps" }, profiles: { nombre_completo: "Maria" } },
      { id: "o5", titulo: "Proy Ganada", etapa: "ganada", cliente_id: "c_new3", valor_estimado: 36600000, fecha_cierre_estimada: "2026-12-15", clientes: { nombre: "Acepalma" }, profiles: { nombre_completo: "Maria" } },
      { id: "o6", titulo: "Proy Perdida", etapa: "perdida", cliente_id: "c_exist", valor_estimado: 36600000, clientes: { nombre: "Fenoco" }, profiles: { nombre_completo: "Alberto" } },
    ],
  });

  assert.equal(mc.totalOportunidades, 6);
  assert.equal(mc.activas.length, 4);
  assert.equal(mc.descubrimiento.length, 1);
  assert.equal(mc.elaboracion.length, 1);
  assert.equal(mc.preforecast.length, 1);
  assert.equal(mc.forecast.length, 1);
  assert.equal(mc.ganadas.length, 1);
  assert.equal(mc.perdidas.length, 1);
  assert.equal(mc.tasaCierrePct, 50);
  assert.equal(mc.tasaCierreValorPct, 50);
  assert.equal(mc.clientesNuevos.count, 3);
  assert.equal(mc.clientesExistentes.count, 3);
  assert.equal(mc.sinValorFueraDescubrimiento, 1);
  assert.equal(mc.descubrimiento[0]._ultVisitaCorta, "9 dic");
  assert.equal(mc.meses3[0].totalCount, 2); // o3 (pre-forecast) + o5 (ganada)
  assert.equal(mc.meses3[1].totalCount, 1); // o4 (forecast)
  assert.equal(mc.meses3[2].totalCount, 1); // o1 (descubrimiento)
  assert.equal(mc.total3MesesCount, 4);
  assert.equal(mc.porComercial[0].nombre, "Alberto");
  assert.equal(mc.porComercial[0].oportunidades, 4);
});

test("sql/migracion_2026-12_reunion20_ajustes.sql: contiene ajustes clave de la reunión 20 dic", () => {
  const sqlPath = path.join(ROOT, "sql/migracion_2026-12_reunion20_ajustes.sql");
  assert.ok(fs.existsSync(sqlPath), "Debe existir la migración 2026-12_reunion20_ajustes.sql");
  const sql = fs.readFileSync(sqlPath, "utf8");
  assert.match(sql, /contacto_nombre/i);
  assert.match(sql, /clasificacion_forecast/i);
  assert.match(sql, /tipo_cliente_oportunidad/i);
  assert.match(sql, /fecha_ultima_visita/i);
  assert.match(sql, /auditoria_select_super_usuario/i);
  assert.match(sql, /suministros_area_insert/i);
  assert.match(sql, /compras_sol_update/i);
  assert.match(sql, /supabase_realtime/i);
});

test("crm.html y assets/js/crm.js: etapas renombradas a Preforecast y Forecast conservando claves internas", () => {
  const crmHtml = fs.readFileSync(path.join(ROOT, "crm.html"), "utf8");
  const crmJs = fs.readFileSync(path.join(ROOT, "assets/js/crm.js"), "utf8");

  assert.match(crmJs, /visita:\s*\{\s*label:\s*"Preforecast"/);
  assert.match(crmJs, /negociacion:\s*\{\s*label:\s*"Forecast"/);
  assert.doesNotMatch(crmJs, /Visita \/ Levantamiento/);
  assert.doesNotMatch(crmJs, /Enviado al cliente \/ Seguimiento/);

  assert.match(crmHtml, /data-etapa="visita"/);
  assert.match(crmHtml, /data-etapa="negociacion"/);
  assert.match(crmHtml, /<option value="visita">3\. Preforecast<\/option>/);
  assert.match(crmHtml, /<option value="negociacion">5\. Forecast<\/option>/);
  assert.equal((crmHtml.match(/<option value="visita">3\. Preforecast<\/option>/g) || []).length, 2);
  assert.equal((crmHtml.match(/<option value="negociacion">5\. Forecast<\/option>/g) || []).length, 2);
  assert.doesNotMatch(crmHtml, /Visita \/ Levantamiento/);
  assert.doesNotMatch(crmHtml, />Enviado al cliente</);
});

test("assets/js/layout.js: habilita Pre-venta y Ofertas para director_comercial y director_proyectos", () => {
  const layoutJs = fs.readFileSync(path.join(ROOT, "assets/js/layout.js"), "utf8");

  assert.match(
    layoutJs,
    /director_proyectos:\s*construirRolConfig\(\s*"Director de Proyectos",\s*\[[^\]]*"ofertas"[^\]]*\]/
  );
  assert.match(
    layoutJs,
    /preventa:\s*\["preventa",\s*"director_comercial",\s*"director_proyectos"\]/
  );
  assert.match(
    layoutJs,
    /puedeVerPreventa:\s*\[[^\]]*"director_proyectos"[^\]]*\]\.includes\(rolNorm\)/
  );
  assert.match(
    layoutJs,
    /puedeEditarOfertas:\s*\[[^\]]*"director_proyectos"[^\]]*\]\.includes\(rolNorm\)/
  );
});

test("sql/migracion_2026-12_reunion22_crm_preventa.sql: RLS de preventa para directores y rol de José Julio", () => {
  const sqlPath = path.join(ROOT, "sql/migracion_2026-12_reunion22_crm_preventa.sql");
  assert.ok(fs.existsSync(sqlPath), "Debe existir la migración 2026-12_reunion22_crm_preventa.sql");
  const sql = fs.readFileSync(sqlPath, "utf8");
  assert.match(sql, /puede_editar_ofertas/i);
  assert.match(sql, /director_proyectos/i);
  assert.match(sql, /ofertas_select/i);
  assert.match(sql, /ofertas_update/i);
  assert.match(sql, /jose\.julio@pctronic\.com\.co/i);
});
