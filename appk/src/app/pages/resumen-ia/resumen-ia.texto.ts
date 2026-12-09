/**
 * Genera el texto del boton "Preparar para IA" a partir del resumen que regresa
 * GET xml-financiero/analisis/resumen-ia. Es una funcion pura: no llama a nada externo.
 */

export type AlcanceResumenIa = 'todo' | 'ingresos' | 'egresos';

export interface OpcionesResumenIa {
  alcance: AlcanceResumenIa;
  ocultarDatos: boolean;
  incluirPrincipales: boolean;
}

export interface ResultadoResumenIa {
  texto: string;
  equivalencias: { alias: string; real: string }[];
}

type Direccion = 'emitido' | 'recibido';

const ETIQUETAS: Record<string, string> = {
  'emitido|I': 'Ingreso: facturas a sus clientes',
  'emitido|E': 'Egreso: notas de crédito que emitió (restan a sus ingresos)',
  'emitido|N': 'Nómina: sueldos que pagó a sus trabajadores',
  'emitido|P': 'Pago: complementos de pago que emitió (total siempre 0)',
  'emitido|T': 'Traslado',
  'recibido|I': 'Ingreso del proveedor: facturas de sus compras o gastos',
  'recibido|E': 'Egreso: notas de crédito de sus proveedores (restan a sus gastos)',
  'recibido|N': 'Nómina: sueldo que recibió como trabajador',
  'recibido|P': 'Pago: complementos de pago recibidos (total siempre 0)',
  'recibido|T': 'Traslado'
};

const COLUMNAS: { clave: string; titulo: string; siempre?: boolean; entero?: boolean }[] = [
  { clave: 'cantidad', titulo: 'Cantidad', siempre: true, entero: true },
  { clave: 'subtotal', titulo: 'Subtotal', siempre: true },
  { clave: 'descuento', titulo: 'Descuento' },
  { clave: 'ivaTrasladado', titulo: 'IVA trasladado' },
  { clave: 'ivaRetenido', titulo: 'IVA retenido' },
  { clave: 'isrRetenido', titulo: 'ISR retenido' },
  { clave: 'iepsRetenido', titulo: 'IEPS retenido' },
  { clave: 'trasladosLocales', titulo: 'Trasl. locales' },
  { clave: 'retencionesLocales', titulo: 'Ret. locales' },
  { clave: 'total', titulo: 'Total', siempre: true }
];

const ALERTAS: Record<string, string> = {
  efectivo: 'pago en efectivo mayor a $2,000 (podría no ser deducible)',
  s01: 'uso de CFDI S01, sin efectos fiscales'
};

const fmt = new Intl.NumberFormat('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const dinero = (n: number | null | undefined): string => `$${fmt.format(Number(n) || 0)}`;
const numero = (n: number | null | undefined): string => fmt.format(Number(n) || 0);
const pl = (n: number, singular: string, plural: string): string => `${n} ${Number(n) === 1 ? singular : plural}`;

function fecha(iso: string | null | undefined): string {
  const m = String(iso || '').match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : String(iso || '');
}

/** Reemplaza RFC, nombres y folios por alias estables (Cliente 1, Proveedor 2, Folio 3...). */
class Alias {
  private mapa = new Map<string, string>();
  private contadores: Record<string, number> = {};
  private lista: { alias: string; real: string }[] = [];

  constructor(private readonly activo: boolean) {}

  parte(rfc: string | null | undefined, nombre: string | null | undefined, prefijo: string): string {
    const real = `${nombre || 'Sin nombre'} (${rfc || 'sin RFC'})`;
    if (!this.activo) {
      return real;
    }
    const llave = `${prefijo}|${String(rfc || nombre || '').trim().toUpperCase()}`;
    return this.obtener(llave, prefijo, real);
  }

  folio(serie: string, folio: string, uuid: string): string {
    const serieFolio = `${serie || ''}${serie && folio ? '-' : ''}${folio || ''}` || 'sin folio';
    const real = uuid ? `${serieFolio} (UUID ${uuid})` : serieFolio;
    if (!this.activo) {
      return serieFolio;
    }
    return this.obtener(`Folio|${String(uuid || serieFolio).toUpperCase()}`, 'Folio', real);
  }

  equivalencias(): { alias: string; real: string }[] {
    return this.lista;
  }

  private obtener(llave: string, prefijo: string, real: string): string {
    const existente = this.mapa.get(llave);
    if (existente) {
      return existente;
    }
    this.contadores[prefijo] = (this.contadores[prefijo] || 0) + 1;
    const alias = `${prefijo} ${this.contadores[prefijo]}`;
    this.mapa.set(llave, alias);
    this.lista.push({ alias, real });
    return alias;
  }
}

function incluyeGrupo(alcance: AlcanceResumenIa, dir: Direccion, tipo: string): boolean {
  if (alcance === 'todo') {
    return true;
  }
  if (alcance === 'ingresos') {
    return (dir === 'emitido' && tipo !== 'N') || (dir === 'recibido' && tipo === 'N');
  }
  return (dir === 'recibido' && tipo !== 'N') || (dir === 'emitido' && tipo === 'N');
}

function tabla(grupos: any[]): string[] {
  const columnas = COLUMNAS.filter((c) => c.siempre || grupos.some((g) => Math.abs(Number(g[c.clave]) || 0) > 0.004));
  const lineas = [
    `| Tipo | ${columnas.map((c) => c.titulo).join(' | ')} |`,
    `|---|${columnas.map(() => '---:').join('|')}|`
  ];
  for (const g of grupos) {
    const etiqueta = ETIQUETAS[`${g.direccion}|${g.tipo}`] || `Tipo ${g.tipo}`;
    const celdas = columnas.map((c) => (c.entero ? String(g[c.clave] || 0) : numero(g[c.clave])));
    lineas.push(`| ${etiqueta} | ${celdas.join(' | ')} |`);
  }
  return lineas;
}

export function generarTextoResumenIa(resumen: any, opciones: OpcionesResumenIa): ResultadoResumenIa {
  const { alcance, ocultarDatos, incluirPrincipales } = opciones;
  const alias = new Alias(ocultarDatos);
  const L: string[] = [];
  const verIngresos = alcance !== 'egresos';
  const verEgresos = alcance !== 'ingresos';
  const nombreAlcance =
    alcance === 'todo' ? 'ingresos y egresos' : alcance === 'ingresos' ? 'solo ingresos' : 'solo egresos';

  // ---------- Instrucciones ----------
  L.push('Eres un asistente para un contador público en México. Abajo está el análisis de los CFDI de un contribuyente, generado por el sistema Kaptah a partir de sus XML.');
  L.push('');
  L.push('Reglas:');
  L.push('- Las cifras ya están calculadas por el sistema: no las recalcules ni inventes datos que no aparezcan aquí.');
  L.push('- Los tipos de comprobante no se suman entre sí: una nota de crédito resta, un complemento de pago no es un ingreso nuevo y el sueldo recibido como trabajador es distinto de los ingresos por su actividad.');
  L.push('- Si algo no se puede concluir con esta información, dilo y sugiere qué documento revisar.');
  L.push('- Responde en español, de forma breve y práctica.');
  if (ocultarDatos) {
    L.push('- Los RFC, nombres y folios fiscales se reemplazaron por alias (Cliente 1, Proveedor 2, Folio 3…). Usa esos mismos alias en tu respuesta.');
  }
  L.push('');

  // ---------- Contribuyente ----------
  const c = resumen?.contribuyente || {};
  L.push('## Contribuyente');
  L.push(ocultarDatos ? '- EL CONTRIBUYENTE (datos ocultos)' : `- ${c.nombre || 'Sin nombre'} (${c.rfc || 'sin RFC'})`);
  if (c.regimenes?.length) {
    L.push(`- Régimen fiscal según sus CFDI emitidos: ${c.regimenes.join(', ')}`);
  }
  L.push(`- Periodo: ${fecha(resumen?.periodo?.fechaInicio)} al ${fecha(resumen?.periodo?.fechaFin)} (por fecha de emisión de los CFDI)`);
  L.push(`- Alcance de este resumen: ${nombreAlcance}`);
  L.push('');

  // ---------- Tablas por tipo ----------
  const grupos: any[] = (resumen?.grupos || []).filter((g: any) => incluyeGrupo(alcance, g.direccion, g.tipo));
  L.push('## Resumen del periodo por tipo de comprobante (importes en MXN, CFDI vigentes)');
  L.push('');
  for (const dir of ['emitido', 'recibido'] as Direccion[]) {
    const propios = grupos.filter((g) => g.direccion === dir);
    L.push(dir === 'emitido' ? '### Emitidos por el contribuyente' : '### Recibidos por el contribuyente');
    if (propios.length) {
      L.push(...tabla(propios));
    } else {
      L.push('Sin CFDI de este tipo en el periodo.');
    }
    L.push('');
  }
  const canc = resumen?.cancelados || {};
  const cancEm = verIngresos ? Number(canc.emitidos) || 0 : 0;
  const cancRe = verEgresos ? Number(canc.recibidos) || 0 : 0;
  if (cancEm || cancRe) {
    L.push(`CFDI cancelados en el periodo (no incluidos en las tablas): ${cancEm} emitidos y ${cancRe} recibidos.`);
    L.push('');
  }

  // ---------- Flujo de efectivo ----------
  const flujo = (f: any, verbo: string, titulo: string) => {
    if (!f) {
      return;
    }
    L.push(`## ${titulo}`);
    L.push(`- Facturas PUE del periodo: ${pl(f.pueCantidad, 'factura', 'facturas')} por ${dinero(f.pueSinIva)} sin IVA`);
    L.push(`- ${verbo} con complementos de pago (fecha de pago en el periodo): ${pl(f.complementosCantidad, 'documento pagado', 'documentos pagados')} por ${dinero(f.complementosSinIva)} sin IVA, en proporción a cada factura`);
    L.push(`- Total ${verbo.toLowerCase()} en el periodo sin IVA: ${dinero(f.totalSinIva)}`);
    if (f.complementosSinFactura?.cantidad) {
      L.push(`- Atención: ${pl(f.complementosSinFactura.cantidad, 'pago', 'pagos')} por ${dinero(f.complementosSinFactura.importe)} corresponden a facturas que no están en el sistema; no se incluyeron en el total.`);
    }
    L.push('');
  };
  if (verIngresos) {
    flujo(resumen?.cobrado, 'Cobrado', 'Ingresos cobrados (base de flujo de efectivo)');
  }
  if (verEgresos) {
    flujo(resumen?.pagado, 'Pagado', 'Gastos pagados (facturas de proveedores, base de flujo de efectivo)');
  }

  // ---------- PPD con saldo ----------
  const ppd = (p: any, titulo: string, prefijo: string) => {
    if (!p) {
      return;
    }
    L.push(`## ${titulo}`);
    if (!p.cantidad) {
      L.push('Ninguna factura PPD del periodo tiene saldo pendiente.');
      L.push('');
      return;
    }
    L.push(`${pl(p.cantidad, 'factura PPD', 'facturas PPD')} del periodo con saldo, por ${dinero(p.saldo)} en total:`);
    for (const d of p.documentos || []) {
      L.push(`- ${alias.folio(d.serie, d.folio, d.uuid)} del ${fecha(d.fecha)}, ${alias.parte(d.rfc, d.nombre, prefijo)}: total ${dinero(d.total)}, pagado ${dinero(d.pagado)}, saldo ${dinero(d.saldo)}`);
    }
    if ((p.documentos || []).length < p.cantidad) {
      L.push(`- (se muestran las ${p.documentos.length} con mayor saldo)`);
    }
    L.push('');
  };
  if (verIngresos) {
    ppd(resumen?.ppdPorCobrar, 'Facturas PPD por cobrar', 'Cliente');
  }
  if (verEgresos) {
    ppd(resumen?.ppdPorPagar, 'Facturas PPD por pagar', 'Proveedor');
  }

  // ---------- Principales contrapartes ----------
  if (incluirPrincipales) {
    const lista = (items: any[], titulo: string, prefijo: string) => {
      if (!items?.length) {
        return;
      }
      L.push(`## ${titulo}`);
      for (const x of items) {
        L.push(`- ${alias.parte(x.rfc, x.nombre, prefijo)}: ${pl(x.cantidad, 'factura', 'facturas')}, ${dinero(x.subtotal)} sin IVA, ${dinero(x.total)} total`);
      }
      L.push('');
    };
    if (verIngresos) {
      lista(resumen?.principalesClientes, 'Principales clientes (facturas emitidas)', 'Cliente');
    }
    if (verEgresos) {
      lista(resumen?.principalesProveedores, 'Principales proveedores (facturas recibidas)', 'Proveedor');
    }
  }

  // ---------- Alertas ----------
  if (verEgresos) {
    const alertas: any[] = resumen?.alertas || [];
    L.push('## Alertas detectadas por el sistema');
    if (!alertas.length) {
      L.push('Sin alertas de deducibilidad en las facturas recibidas.');
    }
    for (const a of alertas) {
      L.push(`- ${alias.folio(a.serie, a.folio, a.uuid)} del ${fecha(a.fecha)}, ${alias.parte(a.rfc, a.nombre, 'Proveedor')}, ${dinero(a.total)}: ${ALERTAS[a.tipo] || a.tipo}`);
    }
    L.push('');
  }

  L.push('## Lo que necesito');
  L.push('Explícame en pocas líneas qué muestran estas cifras, qué puntos debo revisar con el contribuyente y si ves algo inusual.');

  return { texto: L.join('\n'), equivalencias: alias.equivalencias() };
}