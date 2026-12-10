import { Component, WritableSignal, computed, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { CoberturaClavesComponent, DistribucionClavesComponent, ResumenClavesComponent, resumirClaves } from '../cobertura-claves';
import { Consulta, Fila, Informe, PresetVentana, RangoFechas, ZonaAlmacen } from '../../../models/SurtimientoPrimerNivel';
import { SurtimientoPrimerNivelService } from '../../../services/surtimiento-primer-nivel.service';
import { agregarHojasProgramaticas } from './surtimiento-excel-programas';
import { agregarResumenEjecutivo, hojaOperativa, porcentajeExcel } from '../surtimiento-excel-resumen';

@Component({standalone:true,imports:[CommonModule,FormsModule,RouterLink,CoberturaClavesComponent,DistribucionClavesComponent,ResumenClavesComponent],templateUrl:'./surtimiento.component.html',styleUrl:'./surtimiento.component.css'})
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
    const municipio = this.municipio().trim().toUpperCase();
    const unidad = this.unidad().trim().toUpperCase();
    const clave = this.clave().trim();
    return filas.filter(f => (!municipio || (f.municipio || '').toUpperCase().includes(municipio)) &&
      (!unidad || (f.nombre + ' ' + f.clues).toUpperCase().includes(unidad)) &&
      (!clave || (f.clave || '').includes(clave)));
  }
  pedidosFiltrados=computed(()=>this.filtrar(this.informe()?.filas??[]));
  sinPedidoFiltradas=computed(()=>this.filtrar(this.informe()?.sinSolicitud??[]));
  sustitucionesFiltradas=computed(()=>(this.informe()?.sustituciones??[]).filter(s=>(s.municipio||'').toUpperCase().includes(this.municipio().trim().toUpperCase()) &&
    (s.nombre+' '+s.clues).toUpperCase().includes(this.unidad().trim().toUpperCase()) &&
    (s.claveSolicitada+' '+s.claveSustituta).includes(this.clave().trim())));
  filtradas=computed(()=>this.vista()?this.sinPedidoFiltradas():this.pedidosFiltrados());
  unidades=computed(()=>{
    const grupos=new Map<string, {nombre:string; municipio:string; jurisdiccion:string; clues:string; solicitadas:number; evaluables:number; cubiertas:number; parciales:number; sinSalida:number; sinSalidaEvaluable:number}>();
    // El detalle ya contiene una sola fila por CLUES y clave del periodo.
    for(const f of this.pedidosFiltrados()) {
      const u=grupos.get(f.clues)??{nombre:f.nombre,municipio:f.municipio,jurisdiccion:f.jurisdiccion||'N/D',clues:f.clues,solicitadas:0,evaluables:0,cubiertas:0,parciales:0,sinSalida:0,sinSalidaEvaluable:0};
      grupos.set(f.clues,u);
      if(!f.clave || f.solicitado===null || f.solicitado<=0) continue;
      u.solicitadas++;
      if(f.tieneMovimiento===false) u.sinSalida++;
      if(f.cobertura===null) continue;
      u.evaluables++;
      if(f.surtido>=f.solicitado) u.cubiertas++;
      else if(f.surtido>0) u.parciales++;
      else if(f.tieneMovimiento===false) u.sinSalidaEvaluable++;
    }
    return [...grupos.values()].map(u=>({...u,porClaves:u.evaluables?100*u.cubiertas/u.evaluables:null}))
      .sort((a,b)=>{
        if(a.porClaves===null && b.porClaves!==null) return 1;
        if(a.porClaves!==null && b.porClaves===null) return -1;
        return (b.porClaves??0)-(a.porClaves??0)||a.nombre.localeCompare(b.nombre)||a.clues.localeCompare(b.clues);
      });
  });
  resumen = computed(() => resumirClaves(this.unidades()));
  readonly distribucion = computed(() => {
    const resumen = this.resumen();
    // La tarjeta histórica también cuenta filas no evaluables sin salida.
    const sinSalida = this.unidades().reduce((total, unidad) => total + unidad.sinSalidaEvaluable, 0);
    return {
      ...resumen,
      sinSalida,
      sinCoberturaConMovimiento: resumen.evaluables - resumen.cubiertas - resumen.parciales - sinSalida,
    };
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
    const x = await import('xlsx');
    if (r !== this.informe() || this.pendiente()) return;
    const libro = x.utils.book_new();
    const hoja = (nombre: string, filas: unknown[][], anchos?: number[]) => hojaOperativa(x, libro, nombre, filas, anchos);
    const almacenesTexto = r.zonas.join(', ');
    const ventanaATexto = `${r.ventanaSolicitudes.desde} a ${r.ventanaSolicitudes.hasta}`;
    const ventanaBTexto = `${r.ventanaSalidas.desde} a ${r.ventanaSalidas.hasta}`;
    const unidades = this.unidades();
    const distribucion = this.distribucion();
    const pedidos = this.pedidosFiltrados();
    const sinSolicitud = this.sinPedidoFiltradas();
    const incidencias = r.incidencias.filter(i => !i.startsWith('Destino por validar · ID ausente'));
    const sustituciones = this.sustitucionesFiltradas();
    agregarResumenEjecutivo(x, libro, 'RESUMEN_EJECUTIVO', {
      nivel: 'Primer',
      corte: r.corte,
      parametros: [
        ['Ventana A · Solicitudes', ventanaATexto],
        ['Ventana B · Salidas SAS', ventanaBTexto],
        ['Almacenes SAS', almacenesTexto || 'N/D'],
        ['Fuentes de abastecimiento', 'Salidas SAS'],
        ['Filtros aplicados', 'Municipio: ' + (this.municipio().trim() || 'Todos') + ' · Unidad: ' + (this.unidad().trim() || 'Todas') + ' · CNIS: ' + (this.clave().trim() || 'Todas')],
      ],
      resumen: this.resumen(),
      sinSalidaEvaluables: distribucion.sinSalida,
      sinCoberturaConMovimiento: distribucion.sinCoberturaConMovimiento,
      unidades, sinSolicitud: sinSolicitud.length, incidencias: incidencias.length, sustituciones: sustituciones.length,
      notas: [
        'Ventanas inclusivas e independientes en America/Tijuana. Con un almacén se compara su aportación con el pedido completo.',
        'SAS suma salidas registradas con su signo original. La última salida no acredita cierre de almacén ni recepción física.',
        'Las solicitudes se acumulan en ventana A. Las reexportaciones o correcciones podrían incrementar el total.',
        ...(r.limitacionesTemporales.length ? [
          r.limitacionesTemporales.length + ' unidades presentan varios ciclos. Las salidas no se atribuyen a una cabecera específica.',
        ] : []),
      ],
    });
    const encabezado = ['MUNICIPIO', 'JURISDICCIÓN', 'Unidad médica', 'CLUES', 'Claves solicitadas', 'Evaluables', 'Cubiertas', 'Parciales', 'Sin salida', '% claves abastecidas', 'Ventana A: Solicitudes', 'Ventana B: Salidas SAS', 'Almacenes incluidos', 'Corte'];
    hoja('COBERTURA_POR_UNIDAD', [encabezado, ...unidades.map(u => [u.municipio, u.jurisdiccion, u.nombre, u.clues, u.solicitadas, u.evaluables, u.cubiertas, u.parciales, u.sinSalida, porcentajeExcel(u.porClaves), ventanaATexto, ventanaBTexto, almacenesTexto, r.corte])], [20, 20, 38, 18, 20, 14, 14, 14, 14, 22, 28, 28, 20, 18]);
    for (const [nombre, filas] of [['Conciliación', pedidos], ['Sin solicitud', sinSolicitud]] as const) {
      hoja(nombre, [
        ['CLUES', 'Unidad', 'MUNICIPIO', 'JURISDICCIÓN', 'CNIS', 'Descripción', 'Solicitado acumulado', 'Surtido registrado SAS', 'Pendiente', 'Excedente', 'Estado', 'IDs de solicitudes', 'Trazabilidad de solicitudes', 'Ventana A: Solicitudes', 'Ventana B: Salidas SAS', 'Almacenes incluidos', 'Corte'],
        ...filas.map(f => [f.clues, f.nombre, f.municipio, f.jurisdiccion || 'N/D', f.clave, f.descripcion, f.solicitado, f.surtido, f.pendiente, f.excedente, f.estado, f.solicitudIds.join(', '), f.solicitudes.map(s => s.id + ' | ' + s.fecha + ' | ' + (s.periodo || 'Sin periodo') + ' | ' + s.tipo).join('\n'), ventanaATexto, ventanaBTexto, almacenesTexto, r.corte]),
      ], [18, 38, 20, 20, 19, 54, 22, 22, 14, 14, 32, 38, 48]);
    }
    hoja('Incidencias', [['Incidencia'], ...incidencias.map(i => [i])], [75]);
    hoja('SUSTITUCIONES_POTENCIALES', [[
      'MUNICIPIO', 'JURISDICCIÓN', 'Unidad médica', 'CLUES', 'Clave solicitada', 'Descripción solicitada', 'Pendiente directo',
      'Clave sustituta surtida', 'Descripción SAS', 'Cantidad sustituta', 'Factor configurado',
      'Cantidad equivalente potencial', 'Potencial aplicable', 'Relación', 'Ambigua', 'Ventana A: Solicitudes', 'Ventana B: Salidas SAS', 'Almacenes incluidos', 'Corte',
    ], ...sustituciones.map(s => [
      s.municipio, s.jurisdiccion || 'N/D', s.nombre, s.clues, s.claveSolicitada, s.descripcionSolicitada, s.pendienteDirecto,
      s.claveSustituta, s.descripcionSas, s.cantidadSustituta, s.factor, s.cantidadEquivalente,
      s.potencialAplicable, s.estado, s.ambigua ? 'Sí' : 'No', ventanaATexto, ventanaBTexto, almacenesTexto, r.corte,
    ])], [20, 20, 38, 18, 20, 48, 18, 22, 48, 24, 18, 28, 28, 42, 12]);
    const fechaGeneracion = new Intl.DateTimeFormat('es-MX', {
      dateStyle: 'medium', timeStyle: 'short', timeZone: 'America/Tijuana',
    }).format(new Date());
    agregarHojasProgramaticas(x, libro, r, pedidos, fechaGeneracion);
    hoja('Corte', [
      ['Ventana A: Solicitudes desde', 'Ventana A: Solicitudes hasta', 'Ventana B: Salidas SAS desde', 'Ventana B: Salidas SAS hasta', 'Almacenes incluidos', 'Fecha efectiva de corte', 'Zona', 'ID almacén'],
      ...r.ventanas.map(v => [r.ventanaSolicitudes.desde, r.ventanaSolicitudes.hasta, r.ventanaSalidas.desde, r.ventanaSalidas.hasta, almacenesTexto, r.corte, v.zona, v.almacenId]),
    ]);
    x.writeFile(libro, `Surtimiento-Primer-Nivel-A_${r.ventanaSolicitudes.desde}_a_${r.ventanaSolicitudes.hasta}-B_${r.ventanaSalidas.desde}_a_${r.ventanaSalidas.hasta}.xlsx`);
  }
}
