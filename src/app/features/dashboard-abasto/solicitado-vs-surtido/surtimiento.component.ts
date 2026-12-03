import { Component, WritableSignal, computed, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { Consulta, Fila, Informe, PresetVentana, RangoFechas, ZonaAlmacen } from '../../../models/SurtimientoPrimerNivel';
import { SurtimientoPrimerNivelService } from '../../../services/surtimiento-primer-nivel.service';
import { agregarHojasProgramaticas } from './surtimiento-excel-programas';

@Component({standalone:true,imports:[CommonModule,FormsModule,RouterLink],templateUrl:'./surtimiento.component.html',styleUrl:'./surtimiento.component.css'})
export class SurtimientoComponent {
  private api=inject(SurtimientoPrimerNivelService);
  readonly todasZonas: ZonaAlmacen[] = ['AZM', 'AZT', 'AZE'];
  readonly hoyTijuana = new Intl.DateTimeFormat('en-CA', { year: 'numeric', month: '2-digit', day: '2-digit', timeZone: 'America/Tijuana' }).format(new Date());
  readonly mesActualTijuana = this.hoyTijuana.slice(0, 7);
  mes = this.mesActualTijuana;
  preset: PresetVentana = 'MES_OPERATIVO';
  zona: ZonaAlmacen | '' = '';
  ventanaSolicitudes: RangoFechas = { desde: '', hasta: '' };
  ventanaSalidas: RangoFechas = { desde: '', hasta: '' };
  informe=signal<Informe|null>(null);
  ocupado=signal(false);
  error=signal('');
  municipio=signal(''); unidad=signal(''); clave=signal('');
  readonly registrosPorPagina=10;
  paginaConciliacion=signal(1);
  paginaSinSolicitud=signal(1);
  paginaCobertura=signal(1);
  paginaSustituciones=signal(1);
  vista=signal(false);
  pendiente=signal(false);
  private filtrar(filas: Fila[]) {
    return filas.filter(f=>(f.municipio||'').toUpperCase().includes(this.municipio().trim().toUpperCase()) &&
      (f.nombre+' '+f.clues).toUpperCase().includes(this.unidad().trim().toUpperCase()) && (f.clave||'').includes(this.clave().trim()));
  }
  pedidosFiltrados=computed(()=>this.filtrar(this.informe()?.filas??[]));
  sinPedidoFiltradas=computed(()=>this.filtrar(this.informe()?.sinSolicitud??[]));
  sustitucionesFiltradas=computed(()=>(this.informe()?.sustituciones??[]).filter(s=>(s.municipio||'').toUpperCase().includes(this.municipio().trim().toUpperCase()) &&
    (s.nombre+' '+s.clues).toUpperCase().includes(this.unidad().trim().toUpperCase()) &&
    (s.claveSolicitada+' '+s.claveSustituta).includes(this.clave().trim())));
  filtradas=computed(()=>this.vista()?this.sinPedidoFiltradas():this.pedidosFiltrados());
  unidades=computed(()=>{
    const grupos=new Map<string, {nombre:string; municipio:string; jurisdiccion:string; clues:string; solicitadas:number; evaluables:number; cubiertas:number; parciales:number; sinSalida:number; cantidad:number; cubierta:number}>();
    // El detalle ya contiene una sola fila por CLUES y clave del periodo.
    for(const f of this.pedidosFiltrados()) {
      const u=grupos.get(f.clues)??{nombre:f.nombre,municipio:f.municipio,jurisdiccion:f.jurisdiccion||'N/D',clues:f.clues,solicitadas:0,evaluables:0,cubiertas:0,parciales:0,sinSalida:0,cantidad:0,cubierta:0};
      grupos.set(f.clues,u);
      if(!f.clave || f.solicitado===null || f.solicitado<=0) continue;
      u.solicitadas++;
      if(f.tieneMovimiento===false) u.sinSalida++;
      if(f.cobertura===null) continue;
      u.evaluables++;
      u.cantidad+=f.solicitado;
      u.cubierta+=Math.min(Math.max(f.surtido,0),f.solicitado);
      if(f.surtido>=f.solicitado) u.cubiertas++;
      else if(f.surtido>0) u.parciales++;
    }
    return [...grupos.values()].map(u=>({...u,porClaves:u.evaluables?100*u.cubiertas/u.evaluables:null,
      porCantidad:u.cantidad?100*u.cubierta/u.cantidad:null}))
      .sort((a,b)=>{
        if(a.porClaves===null && b.porClaves!==null) return 1;
        if(a.porClaves!==null && b.porClaves===null) return -1;
        return (b.porClaves??0)-(a.porClaves??0)||a.nombre.localeCompare(b.nombre)||a.clues.localeCompare(b.clues);
      });
  });
  sinEvaluar=computed(()=>this.unidades().reduce((n,u)=>n+u.solicitadas-u.evaluables,0));
  resumen=computed(()=>{
    const filas=this.pedidosFiltrados();
    const comparables=filas.filter(f=>f.cobertura!==null);
    const solicitado=comparables.reduce((n,f)=>n+(f.solicitado??0),0);
    const pendiente=comparables.reduce((n,f)=>n+(f.pendiente??0),0);
    return {lineas:comparables.length,solicitado,pendiente,cobertura:solicitado?100*this.unidades().reduce((n,u)=>n+u.cubierta,0)/solicitado:null};
  });
  constructor(){this.cambiarMes();}
  totalPaginas(total:number){return Math.max(1,Math.ceil(total/this.registrosPorPagina));}
  paginas(total:number){return Array.from({length:this.totalPaginas(total)},(_,i)=>i+1);}
  paginar<T>(registros:T[],pagina:number){
    const valida=Math.min(Math.max(1,pagina),this.totalPaginas(registros.length));
    const inicio=(valida-1)*this.registrosPorPagina;
    return registros.slice(inicio,inicio+this.registrosPorPagina);
  }
  primerRegistro(total:number,pagina:number){return total?((Math.min(pagina,this.totalPaginas(total))-1)*this.registrosPorPagina)+1:0;}
  ultimoRegistro(total:number,pagina:number){return Math.min(Math.min(pagina,this.totalPaginas(total))*this.registrosPorPagina,total);}
  paginaDetalle(){return this.vista()?this.paginaSinSolicitud():this.paginaConciliacion();}
  cambiarPaginaDetalle(pagina:number){this.cambiarPagina(this.vista()?this.paginaSinSolicitud:this.paginaConciliacion,pagina,this.filtradas().length);}
  cambiarPagina(destino:WritableSignal<number>,pagina:number,total:number){
    destino.set(Math.min(Math.max(1,Number(pagina)||1),this.totalPaginas(total)));
  }
  reiniciarPaginas(){
    this.paginaConciliacion.set(1);this.paginaSinSolicitud.set(1);
    this.paginaCobertura.set(1);this.paginaSustituciones.set(1);
  }
  cambiarFiltros(){this.reiniciarPaginas();}
  cambiarMes() {
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(this.mes)) return;
    const [y, m] = this.mes.split('-').map(Number);
    const ultimoDia = `${this.mes}-${String(new Date(Date.UTC(y, m, 0)).getUTCDate()).padStart(2, '0')}`;
    const desde = `${this.mes}-01`;
    const hasta = ultimoDia > this.hoyTijuana ? this.hoyTijuana : ultimoDia;
    this.ventanaSolicitudes = { desde, hasta };
    this.ventanaSalidas = { desde, hasta };
    this.informe.set(null);
    this.pendiente.set(false);
  }
  aplicarPreset() {
    if (this.preset === 'MES_OPERATIVO') { this.cambiarMes(); return; }
    if (this.preset === 'ULTIMOS_30_DIAS') {
      const hasta = this.hoyTijuana;
      const inicio = new Date(hasta + 'T00:00:00Z');
      inicio.setUTCDate(inicio.getUTCDate() - 29);
      const desde = inicio.toISOString().slice(0, 10);
      this.ventanaSolicitudes = { desde, hasta };
      this.ventanaSalidas = { desde, hasta };
      this.informe.set(null);
      this.pendiente.set(false);
      return;
    }
    this.pendiente.set(true);
  }
  editarFechaPersonalizada() {
    this.preset = 'PERSONALIZADO';
    this.pendiente.set(true);
  }
  editarVentana() { this.pendiente.set(true); }
  async analizar() {
    if (this.ocupado()) return;
    this.error.set('');
    const a = this.ventanaSolicitudes;
    const b = this.ventanaSalidas;
    if (!a.desde || !a.hasta || !b.desde || !b.hasta) {
      this.error.set('Capture fechas válidas en Ventana A (Solicitudes) y Ventana B (Salidas SAS).');
      return;
    }
    if (a.desde > a.hasta || b.desde > b.hasta) {
      this.error.set('La fecha inicial no puede ser posterior a la fecha final.');
      return;
    }
    if (a.hasta > this.hoyTijuana || b.hasta > this.hoyTijuana) {
      this.error.set(`No se permiten fechas posteriores a hoy (${this.hoyTijuana}).`);
      return;
    }
    this.ocupado.set(true);
    const consulta: Consulta = {
      ventanaSolicitudes: { desde: a.desde, hasta: a.hasta },
      ventanaSalidas: { desde: b.desde, hasta: b.hasta },
      zonas: this.zona ? [this.zona] : [...this.todasZonas],
    };
    try {
      const r = await this.api.analizar(consulta); this.informe.set(r);
      this.reiniciarPaginas(); this.pendiente.set(false);
    } catch (e: any) { this.error.set(e.error?.error || 'No se pudo obtener el análisis. Intente de nuevo.'); this.pendiente.set(true); }
    finally { this.ocupado.set(false); }
  }
  async excel() {
    const r = this.informe(); if (!r || this.pendiente()) return;
    const x = await import('xlsx'); const libro = x.utils.book_new();
    const hoja = (nombre: string, datos: unknown[][]) => x.utils.book_append_sheet(libro, x.utils.aoa_to_sheet(datos), nombre);
    const almacenesTexto = r.zonas.join(', ');
    const ventanaATexto = `${r.ventanaSolicitudes.desde} a ${r.ventanaSolicitudes.hasta}`;
    const ventanaBTexto = `${r.ventanaSalidas.desde} a ${r.ventanaSalidas.hasta}`;
    hoja('Corte', [
      ['Ventana A: Solicitudes desde', 'Ventana A: Solicitudes hasta', 'Ventana B: Salidas SAS desde', 'Ventana B: Salidas SAS hasta', 'Almacenes incluidos', 'Fecha efectiva de corte', 'Zona', 'ID almacén'],
      ...r.ventanas.map(v => [r.ventanaSolicitudes.desde, r.ventanaSolicitudes.hasta, r.ventanaSalidas.desde, r.ventanaSalidas.hasta, almacenesTexto, r.corte, v.zona, v.almacenId]),
    ]);
    const formatoPorcentaje = (valor: number) => {
      const centesimas = Math.round(valor * 10000);
      if (centesimas % 100 === 0) return '0%';
      return centesimas % 10 === 0 ? '0.0%' : '0.00%';
    };
    const porcentaje = (v: number | null) => v === null ? 'N/D' : v / 100;
    for (const [nombre, filas] of [['Conciliación', this.pedidosFiltrados()], ['Sin solicitud', this.sinPedidoFiltradas()]] as const) {
      hoja(nombre, [
        ['CLUES', 'Unidad', 'MUNICIPIO', 'JURISDICCIÓN', 'CNIS', 'Descripción', 'Solicitado acumulado', 'Surtido registrado SAS', 'Pendiente', 'Excedente', 'Cobertura %', 'Surtido/solicitado %', 'Estado', 'IDs de solicitudes', 'Trazabilidad de solicitudes', 'Ventana A: Solicitudes', 'Ventana B: Salidas SAS', 'Almacenes incluidos', 'Corte'],
        ...filas.map(f => [f.clues, f.nombre, f.municipio, f.jurisdiccion || 'N/D', f.clave, f.descripcion, f.solicitado, f.surtido, f.pendiente, f.excedente, porcentaje(f.cobertura), porcentaje(f.relacion), f.estado, f.solicitudIds.join(', '), f.solicitudes.map(s => s.id + ' | ' + s.fecha + ' | ' + (s.periodo || 'Sin periodo') + ' | ' + s.tipo).join('\n'), ventanaATexto, ventanaBTexto, almacenesTexto, r.corte]),
      ]);
      filas.forEach((_, i) => [10, 11].forEach(c => {
        const celda = libro.Sheets[nombre][x.utils.encode_cell({ r: i + 1, c })];
        if (celda?.t === 'n') celda.z = formatoPorcentaje(celda.v);
      }));
    }
    hoja('Incidencias', [['Incidencia'], ...r.incidencias.filter(i => !i.startsWith('Destino por validar · ID ausente')).map(i => [i])]);
    const sustituciones = this.sustitucionesFiltradas();
    hoja('SUSTITUCIONES_POTENCIALES', [[
      'MUNICIPIO', 'JURISDICCIÓN', 'Unidad médica', 'CLUES', 'Clave solicitada', 'Descripción solicitada', 'Pendiente directo',
      'Clave sustituta surtida', 'Descripción SAS', 'Cantidad sustituta', 'Factor configurado',
      'Cantidad equivalente potencial', 'Potencial aplicable', 'Relación', 'Ambigua', 'Ventana A: Solicitudes', 'Ventana B: Salidas SAS', 'Almacenes incluidos', 'Corte',
    ], ...sustituciones.map(s => [
      s.municipio, s.jurisdiccion || 'N/D', s.nombre, s.clues, s.claveSolicitada, s.descripcionSolicitada, s.pendienteDirecto,
      s.claveSustituta, s.descripcionSas, s.cantidadSustituta, s.factor, s.cantidadEquivalente,
      s.potencialAplicable, s.estado, s.ambigua ? 'Sí' : 'No', ventanaATexto, ventanaBTexto, almacenesTexto, r.corte,
    ])]);
    libro.Sheets['SUSTITUCIONES_POTENCIALES']['!cols'] = [20, 20, 38, 18, 20, 48, 18, 22, 48, 24, 18, 28, 28, 42, 12].map(wch => ({ wch }));
    const unidades = this.unidades();
    const encabezado = ['MUNICIPIO', 'JURISDICCIÓN', 'Unidad médica', 'CLUES', 'Claves solicitadas', 'Evaluables', 'Cubiertas', 'Parciales', 'Sin salida', '% claves abastecidas', 'Cobertura por cantidad registrada', 'Ventana A: Solicitudes', 'Ventana B: Salidas SAS', 'Almacenes incluidos', 'Corte'];
    hoja('COBERTURA_POR_UNIDAD', [encabezado, ...unidades.map(u => [u.municipio, u.jurisdiccion, u.nombre, u.clues, u.solicitadas, u.evaluables, u.cubiertas, u.parciales, u.sinSalida, porcentaje(u.porClaves), porcentaje(u.porCantidad), ventanaATexto, ventanaBTexto, almacenesTexto, r.corte])]);
    const metodologia = 'SAS refleja salidas registradas. La recepción requiere confirmación de la unidad. La cobertura por cantidad suma unidades de insumos distintos y tiene alcance operativo.';
    const destacadas = unidades.filter(u => u.porClaves !== null).slice(0, 5);
    const contexto: unknown[][] = [
      ['Ventana A: Solicitudes', r.ventanaSolicitudes.desde, r.ventanaSolicitudes.hasta],
      ['Ventana B: Salidas SAS', r.ventanaSalidas.desde, r.ventanaSalidas.hasta],
      ['Almacenes incluidos', almacenesTexto],
      ['Fecha efectiva de corte', r.corte],
      ['Municipio', this.municipio() || 'Todos'],
      ['Unidad', this.unidad() || 'Todas'],
      ['CNIS', this.clave() || 'Todas'],
      ['Unidades con solicitudes', unidades.length],
      ['Metodología', metodologia],
      ['Unidades con mayor cobertura (hasta cinco)', destacadas.map(u => u.nombre + ' (' + u.clues + ')').join(', ') || 'N/D'],
    ];
    hoja('RESUMEN_EJECUTIVO', [...contexto, ['CLUES', 'Unidad médica', 'MUNICIPIO', 'JURISDICCIÓN', 'Claves evaluables', '% claves abastecidas', 'Cobertura por cantidad registrada'], ...unidades.map(u => [u.clues, u.nombre, u.municipio, u.jurisdiccion, u.evaluables, porcentaje(u.porClaves), porcentaje(u.porCantidad)])]);
    for (const [nombre, inicio, columnas] of [['COBERTURA_POR_UNIDAD', 1, [9, 10]], ['RESUMEN_EJECUTIVO', contexto.length + 1, [5, 6]]] as const) {
      const sheet = libro.Sheets[nombre];
      unidades.forEach((_, i) => columnas.forEach(c => {
        const cell = sheet[x.utils.encode_cell({ r: inicio + i, c })];
        if (cell?.t === 'n') cell.z = formatoPorcentaje(cell.v);
      }));
      sheet['!cols'] = (nombre === 'COBERTURA_POR_UNIDAD' ? [20, 20, 38, 18, 20, 14, 14, 14, 14, 22, 34] : [18, 55, 20, 20, 20, 23, 34]).map(wch => ({ wch }));
    }
    const fechaGeneracion = new Intl.DateTimeFormat('es-MX', {
      dateStyle: 'medium', timeStyle: 'short', timeZone: 'America/Tijuana',
    }).format(new Date());
    agregarHojasProgramaticas(x, libro, r, this.pedidosFiltrados(), fechaGeneracion);
    x.writeFile(libro, `Surtimiento-Primer-Nivel-A_${r.ventanaSolicitudes.desde}_a_${r.ventanaSolicitudes.hasta}-B_${r.ventanaSalidas.desde}_a_${r.ventanaSalidas.hasta}.xlsx`);
  }
}
