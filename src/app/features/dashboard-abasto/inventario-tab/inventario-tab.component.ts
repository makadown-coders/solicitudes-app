// src/app/features/dashboard-abasto/inventario/inventario-tab.component.ts
import {
    AfterViewInit,
    // AfterViewInit,
    ChangeDetectionStrategy,
    Component,
    computed,
    effect,
    ElementRef,
    DestroyRef,
    Injector,
    inject,
    OnDestroy,
    signal,
    ViewChild
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { InventarioVistaRow } from '../../../models/inventario-vista.model';
import { ArticulosService } from '../../../services/articulos.service';
import { InventarioService } from '../../../services/inventario.service';
import { ExistenciasTempService } from '../../../services/existencias-temp.service';
import { CitasService } from '../../../services/citas.service';
import { OrdenesClaveModalComponent, OrdenesModalEstado, OrdenSuministroClaveRow } from './ordenes-clave-modal.component';
import { Inventario } from '../../../models/Inventario';
import { combineLatest, finalize, from, Subscription } from 'rxjs';
import { UnidadesService } from '../../../services/unidades.service';
import { TrazabilidadService } from '../../../services/trazabilidad.service';
import { aplicarFactorConversion, FactorUnidad } from '../../../models/factor-unidad';
import { ProveedoresService } from '../../../services/proveedores.service';
import { GruposClavesService } from '../../../services/grupo-clases.service';
import * as XLSX from 'xlsx';
import { StorageSolicitudService } from '../../../services/storage-solicitud.service';
import { BalanceoService } from '../../../services/balanceo.service';
import { KitsService } from '../../../services/kits.service';
import { AbstractTabComponent } from '../../../shared/abstract-tab.component';
import { ActivatedRoute } from '@angular/router';

const NO_CAT = 'NO ESPECIFICADO';

type RdlSMode = 'INV_ALL' | 'RDLS_ALL' | string; // string = codigo de kit

function normalizeCategoria(cat?: string | null): string {
    const s = (cat ?? '').trim();
    return s ? s : NO_CAT;
}

/**
 * Tab de Inventario. Cancelado. Se reemplazará por un módulo más completo a futuro.
 */
@Component({
    selector: 'app-inventario-tab',
    standalone: true,
    imports: [CommonModule, FormsModule, OrdenesClaveModalComponent],
    templateUrl: './inventario-tab.component.html',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class InventarioTabComponent extends AbstractTabComponent implements AfterViewInit, OnDestroy {
    mostradoPorPrimeraVez = false;
    private invSrv = inject(InventarioService);
    private existenciasTempSrv = inject(ExistenciasTempService);

    snapshotCargadoEn = signal<string | null>(null);
    snapshotInfoLoaded = signal(false);

    ngOnInit(): void {
        this.existenciasTempSrv.snapshotInfo()
            .pipe(takeUntilDestroyed(this.destroyRef))
            .subscribe({
                next: (info) => {
                    this.snapshotCargadoEn.set(info?.cargado_en || null);
                    this.snapshotInfoLoaded.set(true);
                },
                error: () => {
                    this.snapshotCargadoEn.set(null);
                    this.snapshotInfoLoaded.set(true);
                },
            });
    }
    private citasSrv = inject(CitasService);
    private artSrv = inject(ArticulosService);
    private unidadesSrv = inject(UnidadesService);
    private trazSrv = inject(TrazabilidadService);
    private provSrv = inject(ProveedoresService);
    private gruposSrv = inject(GruposClavesService);
    private storageSolicitudService = inject(StorageSolicitudService);
    kitRutaSaludElegido = signal<string>('ALL');
    kitsRuta = signal<string[]>([]);
    loadingKitsRuta = signal<boolean>(false);
    rdlsMode = signal<RdlSMode>('INV_ALL'); // default: NO filtrar por RdlS
    clavesRutasSalud = signal<Set<string> | null>(null);
    private balanceoService = inject(BalanceoService);
    private kitsService = inject(KitsService);

    private injector = inject(Injector);
    private destroyRef = inject(DestroyRef);
    private initTimer?: ReturnType<typeof setTimeout>;
    private rdlsRequest?: Subscription;

    // cache reactivo de factores: key = `${clave}__${clues}`
    private factoresMap = signal<Map<string, FactorUnidad>>(new Map());
    private gruposMapa = signal<Map<string, { categoria: string; grupoInsumo: string }>>(new Map());
    private versionCatalogos = signal(0);
    // grupoFiltro = signal<string>('');

    // para evitar disparar múltiples fetches simultáneos
    private fetchingKeys = new Set<string>();
    private consultasFactorActivas = signal<ReadonlySet<string>>(new Set());

    // Filtros UI
    query = signal('');
    fuente = signal<'ALL' | 'HOSPITAL' | 'ALMACEN'>('ALL');
    // categoriaFiltro = signal<string>('');

    // Paginación front
    page = signal(1);
    pageSize = signal(50);
    // 👇 páginas totales según filtro + pageSize
    totalPages = computed(() =>
        Math.max(1, Math.ceil(this.totalItems() / this.pageSize()))
    );

    // Estado
    loading = signal(true);

    // Datos crudos
    private almacenes = signal<Inventario[]>([]);    // inventario$ (almacenes)
    private hospitales = signal<Inventario[]>([]);   // suma de existencias$ por cada unidad

    // Set de claves que están en CPM 
    private cpmsSet = signal<Set<string>>(new Set());
    // + signals
    private articulosMapa = signal<Record<string, { descripcion: string; presentacion?: string; categoria?: string | null }>>({});
    //private citasByClaveLote = signal<Map<string, { precio?: number | null; orden?: string | null; fte?: string | null; proveedor?: string | null }>>(new Map());

    @ViewChild('gridScroll', { static: true }) gridScroll!: ElementRef<HTMLDivElement>;
    @ViewChild('topScroll', { static: true }) topScroll!: ElementRef<HTMLDivElement>;
    @ViewChild('dataTable', { static: true }) dataTable!: ElementRef<HTMLTableElement>;
    @ViewChild('theadEl', { static: true }) theadEl!: ElementRef<HTMLTableSectionElement>;

    tableScrollWidth = 0;
    theadHeight = 0;

    @ViewChild('chartAbasto', { static: true }) chartAbasto!: ElementRef<HTMLDivElement>;
    @ViewChild('chartCategoria', { static: true }) chartCategoria!: ElementRef<HTMLDivElement>;
    @ViewChild('chartFuente', { static: true }) chartFuente!: ElementRef<HTMLDivElement>;

    private onGridScroll = () => { };
    private onTopScroll = () => { };
    private onResize = () => { };

    ngAfterViewInit() {
        if (this.mostradoPorPrimeraVez === false && this.isActive) {
            this.onTabActivated();
        }
    }

    private cargarKitsAfterInit() {
        const grid = this.gridScroll.nativeElement;
        const top = this.topScroll.nativeElement;

        this.onGridScroll = () => { top.scrollLeft = grid.scrollLeft; };
        this.onTopScroll = () => { grid.scrollLeft = top.scrollLeft; };
        this.onResize = () => this.measureGrid();

        grid.addEventListener('scroll', this.onGridScroll, { passive: true });
        top.addEventListener('scroll', this.onTopScroll, { passive: true });
        window.addEventListener('resize', this.onResize);

        effect(() => {
            this.pageSlice();
            queueMicrotask(() => {
                if (!this.destroyRef.destroyed) this.measureGrid();
            });
        }, { injector: this.injector });

        this.cargarKitsRutaSalud();
        this.onRdlSModeChange('INV_ALL');
    }

    private measureGrid() {
        const table = this.dataTable?.nativeElement;
        const thead = this.theadEl?.nativeElement;
        if (!table || !thead) return;

        // ancho real scrolleable de la tabla
        this.tableScrollWidth = table.scrollWidth;
        // alto real del thead para posicionar la barra top
        this.theadHeight = thead.getBoundingClientRect().height;
    }

    constructor(activatedRoute: ActivatedRoute) {
        super();
        this.constructorDeTab();
        // Si viene con parámetros de ruta (que la ruta contenga el texto 'existencias'), hacer this.isActive = true
        if (activatedRoute.snapshot.url[0]?.path === 'existencias') {
            this.isActive = true;
            this.mostradoPorPrimeraVez = true;
            this.initTimer = setTimeout(() => this.cargarKitsAfterInit(), 100);
        }
    }

    constructorDeTab() {
        this.invSrv.loadCitasSlimIfNeeded();
        // 0) Cargar grupos de claves una vez (cachea e indexa)
        this.gruposSrv.load().pipe(takeUntilDestroyed(this.destroyRef)).subscribe(mp => {
            // lo guardamos como Map<string, {categoria, grupoInsumo}>
            const flat = new Map<string, { categoria: string; grupoInsumo: string }>();
            for (const [k, v] of mp.entries()) flat.set(k, { categoria: v.categoria, grupoInsumo: v.grupoInsumo });
            this.gruposMapa.set(flat);
        });
        // 1)  Cargar unidades una vez (cachea e indexa)
        this.unidadesSrv.load().pipe(takeUntilDestroyed(this.destroyRef))
            .subscribe(() => this.versionCatalogos.update(version => version + 1));
        // 2)  Cargar proveedores una vez (cachea e indexa)
        this.provSrv.load().pipe(takeUntilDestroyed(this.destroyRef))
            .subscribe(() => this.versionCatalogos.update(version => version + 1));
        // 3) Almacenes (ya lo emite tu servicio)
        this.invSrv.inventario$.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(rows => {
            if (!rows || rows.length === 0) {
                rows = this.storageSolicitudService.getInventarioFromLocalStorage();
            }
            this.almacenes.set(rows ?? []);
        });

        // 4) Hospitales: combinamos TODAS las existencias$ (map) en un solo arreglo
        const existenciasStreams = Array.from(this.invSrv.existencias$.values());
        if (existenciasStreams.length) {
            combineLatest(existenciasStreams).pipe(takeUntilDestroyed(this.destroyRef)).subscribe(listas => {
                const merged = ([] as Inventario[]).concat(...listas);
                this.hospitales.set(merged);
            });
        }

        // 6) Artículos → mapa por clave { descripcion, presentacion }
        // TODO: Corregir la obtencion de articulo para que traiga campos descripcion y presentacion
        this.artSrv.getArticulosMapa?.().pipe(takeUntilDestroyed(this.destroyRef)).subscribe((m: any) => {
            this.articulosMapa.set(m ?? {});
        });

        // 7) Quitar loading cuando tengamos algo
        effect(() => {
            if (this.almacenes().length || this.hospitales().length) this.loading.set(false);
        });

        // 8)🔎 Prefetch de factores para las filas visibles (página actual)
        effect(() => {
            const current = this.pageEntries();
            // junta los pares únicos clave__clues
            const missing: Array<{ clave: string; cluesimb: string; key: string }> = [];
            const cache = this.factoresMap();
            const keysInBatch = new Set<string>();

            for (const { row: r, factorKey: key } of current) {
                const clave = r.clave;
                const cluesimb = (r.clues || '').trim();
                if (!clave || !cluesimb) continue;
                if (!cache.has(key) && !this.fetchingKeys.has(key) && !keysInBatch.has(key)) {
                    keysInBatch.add(key);
                    missing.push({ clave, cluesimb, key });
                }
            }

            if (!missing.length) return;

            // dispara en paralelo pero con cache y control de re-entradas
            for (const { key } of missing) this.fetchingKeys.add(key);
            this.consultasFactorActivas.update(actuales => new Set([...actuales, ...keysInBatch]));
            from(Promise.allSettled(
                missing.map(({ clave, cluesimb, key }) =>
                    this.trazSrv.getFactorConversionPorUnidad(clave, cluesimb).finally(() => {
                        if (this.destroyRef.destroyed) return;
                        this.consultasFactorActivas.update(actuales => {
                            const siguientes = new Set(actuales);
                            siguientes.delete(key);
                            return siguientes;
                        });
                    }))
            )).pipe(
                takeUntilDestroyed(this.destroyRef),
                finalize(() => {
                    for (const { key } of missing) this.fetchingKeys.delete(key);
                }),
            ).subscribe(results => {
                if (!results.some(result => result.status === 'fulfilled')) return;
                this.factoresMap.update(current => {
                    const next = new Map(current);
                    results.forEach((result, i) => {
                        if (result.status === 'fulfilled') next.set(missing[i].key, result.value);
                    });
                    return next;
                });
            });
        });

        effect(() => {
            this.query();
            this.fuente();
            this.kitRutaSaludElegido();
            this.page.set(1);
        });

        // effect(() => {
        // cuando cambia la categoría seleccionada, limpiamos el grupo seleccionado
        // this.categoriaFiltro();
        // this.grupoFiltro.set('');
        // });

        effect(() => {
            const tp = this.totalPages();
            const p = this.page();
            if (p > tp) this.page.set(tp);
            if (p < 1) this.page.set(1);
        });

        effect(() => {
            // cuando cambian filtros/paginación, actualizamos gráficos con TODO el filtrado (no solo slice)
            this.filteredEntries();
        });
    }

    // Normaliza a “base” de categoría (medicamento / material / otro)
    /* catBase = (s: string | null | undefined) => {
        const t = (s ?? '').toLowerCase();
        if (t.includes('medica')) return 'MEDICAMENTO';             // “Medicamentos”
        if (t.includes('material')) return 'MATERIAL DE CURACIÓN';  // “Material de Curación”
        return 'OTRA';
    }; */

    /*
    gruposDisponibles = computed(() => {
        const catSel = this.categoriaFiltro();
        const base = this.catBase(catSel);
        if (base === 'OTRA') return [];

        const set = new Set<string>();
        for (const r of this.rows()) {
            if (!r.grupoInsumo) continue;
            const baseRow = this.catBase(r.categoria ?? '');
            if (baseRow === base) set.add(r.grupoInsumo);
        }
        return Array.from(set).sort((a, b) => a.localeCompare(b));
    });    

    categoriasDisponibles = computed(() => {
        const set = new Set(this.rows().map(r => r.categoria).filter(Boolean) as string[]);
        return Array.from(set).sort();
    });*/

    // saltar varias páginas de un jalón
    jump(by: number) {
        const target = Math.min(this.totalPages(), Math.max(1, this.page() + by));
        this.page.set(target);
        // opcional: subir el grid al inicio
        this.gridScroll?.nativeElement?.scrollTo({ top: 0, behavior: 'smooth' });
    }

    goTo(n: number) {
        if (n >= 1 && n <= this.totalPages()) {
            this.page.set(n);
            this.gridScroll?.nativeElement?.scrollTo({ top: 0, behavior: 'smooth' });
        }
    }

    // 🔎 Mapeo a las 18 columnas + extras
    private indexedRows = computed(() => {
        // Los índices de unidades y proveedores se actualizan al completar sus catálogos.
        this.versionCatalogos();
        const grupos = this.gruposMapa();
        const citasPorLote = this.invSrv.citasByClaveLote();
        const articulos = this.articulosMapa();

        const mapRow = (inv: Inventario, tipo: 'HOSPITAL' | 'ALMACEN'): InventarioVistaRow => {
            const clave = this.invSrv.normalizarClave(inv.clave);

            // 1) CLUES: directo si viene; si no, por nombre de unidad/almacén
            const cluesDirecto = (inv as any).clues ?? (inv as any).cluesimb ?? null;
            const nombreUnidad = (inv as any).unidad ?? (inv as any).almacen ?? null;
            const clues = (cluesDirecto ?? this.unidadesSrv.getCluesimbFor(nombreUnidad ?? undefined, undefined) ?? '').trim();
            const cluesSSA = this.unidadesSrv.getCluesSSAFor(nombreUnidad ?? undefined, undefined) ?? '';

            // 2) Citas y Artículos
            const keyCita = `${clave}__${cleanLote(inv.lote)}`;
            const citas = citasPorLote.get(keyCita) || [];
            const art = articulos[clave] ?? {};

            const dispBase = Math.max(0, toNum(inv.disponible) - toNum(inv.comprometidos));

            // 4) categoria de clave
            let grupoInsumo: string | null = null;
            // let categoria: string | null = art.categoria ?? null;
            const hit = grupos.get(clave);
            if (hit) {
                // const esMedsOMat = catLower.includes('medicamentos') || catLower.includes('material');
                grupoInsumo = hit.grupoInsumo;
            }

            const ordenDeSuministro = this.joinUnique(citas.map(x => x.orden));
            // const proveedorTexto = this.joinUnique(citas.map(x => x.proveedor));

            const proveedorPrimero = (citas.find(x => !!x.proveedor)?.proveedor) ?? '';
            const prov = this.provSrv.findByNombre(proveedorPrimero);
            const rfcProveedor = prov?.rfc ?? null;

            // Para precio/fuente: mantengo compatibilidad tomando el primer valor “usable”
            const precioUnitario = this.firstNum(citas.map(x => x.precio));
            const fuenteFin = this.firstStr(citas.map(x => x.fte)) ?? (inv as any).fuente ?? null;

            return {
                entidadFederativa: 'BAJA CALIFORNIA',
                clues,
                procedencia: inv.procedencia,
                ordenDeSuministro: ordenDeSuministro || null,
                rfcProveedor: rfcProveedor,
                fuenteFinanciamiento: fuenteFin,
                partidaPresupuestal: slicePartida(inv.partida),
                clave,
                categoria: normalizeCategoria(art.categoria),
                grupoInsumo,
                descripcion: safeStr(inv.descripcion) || art.descripcion || null,
                precioUnitario: precioUnitario,
                valorTotal: (precioUnitario != null ? precioUnitario * dispBase : null),
                insumoEnCPM: 'SI', // cpms.has(clave) ? 'SI' : 'NO',
                estadoInsumo: 1,
                inventarioDisponible: dispBase,
                unidadMedida: art.presentacion ?? null,
                lote: cleanLote(inv.lote),
                fechaCaducidad: inv.caducidad ?
                    formatOrDefault(inv.caducidad, '2025-01-01') :
                    null,
                fechaFabricacion: '2025-01-01',
                fechaRecepcion: formatOrDefault(inv.fecha_entrada, '2025-01-01'),
                unidadOrigenTexto: safeStr((inv as any).almacen) ?? safeStr((inv as any).unidad) ?? null,
                tipoFuente: tipo,
                cluesSSA: cluesSSA
            } as InventarioVistaRow;
        };


        const indexar = (inv: Inventario, tipo: 'HOSPITAL' | 'ALMACEN') => {
            const row = mapRow(inv, tipo);
            return {
                row,
                factorKey: `${row.clave}__${row.clues}`,
                claveRdlS: this.invSrv.normalizarClave(row.clave),
                textos: [row.clave, row.descripcion, row.lote, row.unidadOrigenTexto, row.clues, row.procedencia?.cluesimb]
                    .map(value => (value ?? '').toLowerCase()),
                caducidadVisible: caducidadParaTabla(inv.caducidad, row.fechaCaducidad),
                recepcionVisible: fechaRegistrada(inv.fecha_entrada) ? row.fechaRecepcion : null,
                caducidadOriginal: inv.caducidad,
                recepcionOriginal: inv.fecha_entrada,
            };
        };
        const hos = this.hospitales().map(r => indexar(r, 'HOSPITAL'));
        const alm = this.almacenes().map(r => indexar(r, 'ALMACEN'));
        return [...hos, ...alm];
    });

    private filteredEntries = computed(() => {
        const q = this.query().toLowerCase().trim();
        const f = this.fuente();

        // Nota: aquí kitSel realmente solo sirve para disparar onKitRutaChange; el filtro lo manda el setRutas
        this.kitRutaSaludElegido();
        const setRdlS = this.clavesRutasSalud();

        return this.indexedRows().filter(({ row, claveRdlS, textos }) =>
            (f === 'ALL' || row.tipoFuente === f)
            && (!setRdlS || setRdlS.has(claveRdlS))
            && (!q || textos.some(texto => texto.includes(q))));
    });

    totalItems = computed(() => this.filteredEntries().length);
    private pageEntries = computed(() => {
        const p = this.page(), ps = this.pageSize();
        const start = (p - 1) * ps;
        return this.filteredEntries().slice(start, start + ps);
    });

    // Cada entrada representa una ocurrencia distinta en la versión vigente del inventario.
    trackByFila = (index: number) => this.pageEntries()[index];

    private aplicarFactores(entries: ReturnType<typeof this.indexedRows>): InventarioVistaRow[] {
        const factores = this.factoresMap();
        return entries.map(({ row, factorKey }) => {
            const inventarioDisponible = aplicarFactor(row.inventarioDisponible, factores.get(factorKey));
            if (inventarioDisponible === row.inventarioDisponible) return row;
            return {
                ...row,
                inventarioDisponible,
                valorTotal: row.precioUnitario != null ? row.precioUnitario * inventarioDisponible : null,
            };
        });
    }

    pageSlice = computed(() => this.aplicarFactores(this.pageEntries()));
    presentacionPagina = computed(() => {
        const factores = this.factoresMap();
        const activas = this.consultasFactorActivas();
        return this.pageEntries().map(({ factorKey, caducidadVisible, recepcionVisible }) => {
            const factor = factores.get(factorKey);
            const convertida = factor?.en_dispensacion === 1
                && Number.isFinite(Number(factor.cantidad_fc)) && Number(factor.cantidad_fc) > 1;
            return {
                caducidadVisible,
                recepcionVisible,
                conversion: convertida ? 'Convertida' : activas.has(factorKey)
                    ? 'Conversión pendiente' : 'Cantidad base · conversión sin verificar',
            };
        });
    });
    filtered = computed(() => this.aplicarFactores(this.filteredEntries()));

    prevPage() { this.page.set(Math.max(1, this.page() - 1)); }
    nextPage() { if (this.page() * this.pageSize() < this.totalItems()) this.page.set(this.page() + 1); }

    ngOnDestroy() {
        clearTimeout(this.initTimer);
        const grid = this.gridScroll?.nativeElement;
        const top = this.topScroll?.nativeElement;
        if (grid) grid.removeEventListener('scroll', this.onGridScroll);
        if (top) top.removeEventListener('scroll', this.onTopScroll);
        window.removeEventListener('resize', this.onResize);
    }

    readonly ordenesWindowDays = 30;
    readonly ordenesIncluyeNoRecibidas = true;
    readonly ordenesLimit = 200;
    ordenesModalVisible = signal(false);
    ordenesModalClave = signal('');
    ordenesModalEstado = signal<OrdenesModalEstado>('idle');
    ordenesModalRows = signal<OrdenSuministroClaveRow[]>([]);
    ordenesModalError = signal('');
    private ordenesSub?: Subscription;
    private ordenesRequestSeq = 0;
    private ordenesTriggerEl: HTMLElement | null = null;

    consultarOrdenesDeClave(clave: string, event?: Event) {
        if (event?.currentTarget instanceof HTMLElement) {
            this.ordenesTriggerEl = event.currentTarget;
        }
        const claveNorm = this.invSrv.normalizarClave(clave ?? '').trim().toUpperCase();
        if (!claveNorm) return;

        this.ordenesSub?.unsubscribe();
        const seq = ++this.ordenesRequestSeq;

        this.ordenesModalClave.set(claveNorm);
        this.ordenesModalVisible.set(true);
        this.ordenesModalEstado.set('loading');
        this.ordenesModalRows.set([]);
        this.ordenesModalError.set('');

        this.ordenesSub = this.citasSrv
            .getCitasPorClaveXClave({
                clave: claveNorm,
                windowDays: this.ordenesWindowDays,
                incluyeNoRecibidas: this.ordenesIncluyeNoRecibidas,
                limit: this.ordenesLimit,
            })
            .subscribe({
                next: (resp: { rows?: OrdenSuministroClaveRow[] }) => {
                    if (seq !== this.ordenesRequestSeq || !this.ordenesModalVisible()) return;
                    const rows = Array.isArray(resp?.rows) ? resp.rows : [];
                    this.ordenesModalRows.set(rows);
                    this.ordenesModalEstado.set(rows.length > 0 ? 'loaded' : 'empty');
                },
                error: () => {
                    if (seq !== this.ordenesRequestSeq || !this.ordenesModalVisible()) return;
                    this.ordenesModalError.set('No fue posible consultar las órdenes de suministro.');
                    this.ordenesModalEstado.set('error');
                },
            });
    }

    cerrarOrdenesModal() {
        this.ordenesRequestSeq++;
        this.ordenesSub?.unsubscribe();
        this.ordenesModalVisible.set(false);
        const trigger = this.ordenesTriggerEl;
        this.ordenesTriggerEl = null;
        queueMicrotask(() => trigger?.focus?.());
    }

    reintentarOrdenesModal() {
        const clave = this.ordenesModalClave();
        if (clave) this.consultarOrdenesDeClave(clave);
    }

    joinUnique(list: Array<string | null | undefined>): string {
        const out: string[] = [];
        const seen = new Set<string>();
        for (const v of list) {
            const s = (v ?? '').trim();
            if (!s) continue;
            if (seen.has(s)) continue;
            seen.add(s);
            out.push(s);
        }
        return out.join(', ');
    }

    firstStr(list: Array<string | null | undefined>): string | null {
        for (const v of list) {
            const s = (v ?? '').trim();
            if (s) return s;
        }
        return null;
    }

    firstNum(list: Array<number | null | undefined>): number | null {
        for (const v of list) {
            if (v == null) continue;
            const n = Number(v);
            if (Number.isFinite(n)) return n;
        }
        return null;
    }


    exportandoExcel = signal(false);
    exportError = signal('');

    async exportarExcel() {
        if (this.exportandoExcel()) return;
        this.exportandoExcel.set(true);
        this.exportError.set('');

        // 1) Tomamos TODO lo filtrado (no solo la página)
        const entries = this.filteredEntries();

        try {
            const estadoPrevio = this.trazSrv.getEstadoCargaGlobalFactores?.();
            const diag = estadoPrevio?.estado === 'error' && this.trazSrv.reintentarCargaGlobalFactores
                ? await this.trazSrv.reintentarCargaGlobalFactores()
                : await this.trazSrv.esperarCargaGlobalFactores();

            if (diag.estado === 'error') {
                this.exportError.set('No fue posible obtener los factores de conversión. Puedes reintentar la exportación.');
                return;
            }

            const factoresSnapshot = new Map<string, FactorUnidad | undefined>();
            const paresUnicos = new Map<string, { clave: string; clues: string }>();

            for (const entry of entries) {
                const clues = (entry.row.clues ?? '').trim();
                if (!clues || !entry.row.clave) continue;
                if (!paresUnicos.has(entry.factorKey)) {
                    paresUnicos.set(entry.factorKey, { clave: entry.row.clave, clues });
                }
            }

            for (const [key, par] of paresUnicos.entries()) {
                const factor = await this.trazSrv.getFactorConversionPorUnidad(par.clave, par.clues);
                factoresSnapshot.set(key, factor);
            }

            const rows = entries.map(entry => {
                const r = entry.row;
                const clues = (r.clues ?? '').trim();
                const factor = clues ? factoresSnapshot.get(entry.factorKey) : undefined;
                const base = r.inventarioDisponible ?? 0;
                const disp = (factor && factor.cantidad_fc > 1)
                    ? Math.round((base / factor.cantidad_fc) * 100) / 100
                    : base;
                const valorTotal = r.precioUnitario != null ? r.precioUnitario * disp : null;
                return {
                    ...r,
                    inventarioDisponible: disp,
                    valorTotal,
                };
            });

        // 👇 comparación estricta (respeta acento y mayúsculas)
        const esMedOMat = (cat?: string | null) => {
            if (!cat) return false;
            return (
                cat.localeCompare('MEDICAMENTO', 'es', { sensitivity: 'variant' }) === 0 ||
                cat.localeCompare('MATERIAL DE CURACIÓN', 'es', { sensitivity: 'variant' }) === 0
            );
        };

        // 2) Definimos el orden de columnas (1..20)
        const headers = [
            'ENTIDAD FEDERATIVA',  // 1
            'CLUES',               // 2
            'UNIDAD',
            'ORDEN DE SUMINISTRO', // 3
            'RFC PROVEEDOR',       // 4
            'FUENTE DE FINANCIAMIENTO', // 5
            'PARTIDA PRESUPUESTAL',     // 6
            'CLAVE/CNIS',          // 7
            'CATEGORÍA',            // 8
            'GRUPO / INSUMO',       // 9
            'DESCRIPCIÓN',         // 10
            'PRECIO UNITARIO',     // 11
            'VALOR TOTAL',         // 12
            'INSUMO EN CPM',       // 13
            'ESTADO DEL INSUMO',   // 14
            'INVENTARIO DISPONIBLE', // 15
            'UNIDAD DE MEDIDA',    // 16
            'LOTE',                // 17
            'FECHA DE CADUCIDAD',  // 18
            'FECHA DE FABRICACIÓN',// 19
            'FECHA DE RECEPCIÓN',  // 20
        ] as const;

        // 3) Mapeo a la forma requerida
        const data = rows.map((r, i) => {
            const { caducidadOriginal, recepcionOriginal } = entries[i];
            const incluirGrupo = esMedOMat(r.categoria);
            const unidad = (r.clues && this.unidadesSrv.findByCluesimb(r.clues)?.nombre)
                || r.unidadOrigenTexto
                || '';

            return {
                'ENTIDAD FEDERATIVA': 'BAJA CALIFORNIA',
                'CLUES': r.clues ?? '',
                'UNIDAD': unidad,
                'ORDEN DE SUMINISTRO': r.ordenDeSuministro ?? '',
                'RFC PROVEEDOR': r.rfcProveedor ?? '',
                'FUENTE DE FINANCIAMIENTO': r.fuenteFinanciamiento ?? '',
                'PARTIDA PRESUPUESTAL': r.partidaPresupuestal ?? '',
                'CLAVE/CNIS': r.clave ?? '',
                'CATEGORÍA': r.categoria ?? '',
                'GRUPO / INSUMO': incluirGrupo ? (r.grupoInsumo ?? '') : '',
                'DESCRIPCIÓN': r.descripcion ?? '',
                'PRECIO UNITARIO': r.precioUnitario ?? null,
                'VALOR TOTAL': r.valorTotal ?? null,
                'INSUMO EN CPM': null,
                'ESTADO DEL INSUMO': null,
                'INVENTARIO DISPONIBLE': r.inventarioDisponible ?? 0,
                'UNIDAD DE MEDIDA': r.unidadMedida ?? '',
                'LOTE': r.lote ?? '',

                'FECHA DE CADUCIDAD': formatExcelDate0(caducidadOriginal, r.fechaCaducidad),
                'FECHA DE FABRICACIÓN': null,
                'FECHA DE RECEPCIÓN': formatExcelDate0(recepcionOriginal, r.fechaRecepcion),
            };
        });

        // 4) Hoja y libro
        const ws = XLSX.utils.json_to_sheet(data, { header: [...headers] as any });

        // 5) Ajustes visuales (anchos de columnas aproximados)
        ws['!cols'] = [
            { wch: 18 }, // ENTIDAD
            { wch: 16 }, // CLUES
            { wch: 30 }, // ORDEN
            { wch: 18 }, // RFC
            { wch: 26 }, // FUENTE FIN.
            { wch: 12 }, // PARTIDA
            { wch: 18 }, // CLAVE/CNIS
            { wch: 18 }, // CATEGORÍA
            { wch: 24 }, // GRUPO / INSUMO
            { wch: 60 }, // DESCRIPCIÓN
            { wch: 14 }, // PRECIO UNIT.
            { wch: 16 }, // VALOR TOTAL
            { wch: 12 }, // EN CPM
            { wch: 8 }, // ESTADO
            { wch: 16 }, // DISPONIBLE
            { wch: 18 }, // U. MEDIDA
            { wch: 18 }, // LOTE
            { wch: 20 }, // CADUCIDAD
            { wch: 20 }, // FABRICACIÓN
            { wch: 20 }, // RECEPCIÓN
        ];

        const wb = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(wb, ws, 'Existencias');

        // 6) Nombre del archivo con timestamp
        const stamp = new Date();
        const yyyy = stamp.getFullYear();
        const mm = String(stamp.getMonth() + 1).padStart(2, '0');
        const dd = String(stamp.getDate()).padStart(2, '0');
        const hh = String(stamp.getHours()).padStart(2, '0');
        const mi = String(stamp.getMinutes()).padStart(2, '0');
        const ss = String(stamp.getSeconds()).padStart(2, '0');
        const filename = `Existencias_IMSSB_${yyyy}${mm}${dd}_${hh}${mi}${ss}.xlsx`;

        // 7) Descargar
        XLSX.writeFile(wb, filename, { bookType: 'xlsx' });
        } finally {
            this.exportandoExcel.set(false);
        }
    }

    private cargarKitsRutaSalud(): void {
        this.loadingKitsRuta.set(true);

        this.kitsService.list().pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
            next: (resp: any[]) => {
                const list = (resp ?? []).map(k => k.codigo as string);
                this.kitsRuta.set(list.sort());
                this.loadingKitsRuta.set(false);
            },
            error: (err) => {
                console.error('Error obteniendo kits Ruta de la Salud', err);
                this.kitsRuta.set([]);
                this.loadingKitsRuta.set(false);
            },
        });
    }

    onKitRutaChange(value: string) {
        this.kitRutaSaludElegido.set(value);

        const kitParam = value === 'ALL' ? undefined : value;

        this.cargarClavesRdlS(kitParam);
    }

    private cargarClavesRdlS(kitParam?: string) {
        this.rdlsRequest?.unsubscribe();
        this.rdlsRequest = this.balanceoService.obtenerClavesRutasSalud(kitParam)
            .pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
            next: (resp: any) => {
                const set = new Set<string>(
                    (resp.claves ?? []).map((c: string) => this.invSrv.normalizarClave(c))
                );
                this.clavesRutasSalud.set(set);
            },
            error: (err) => {
                console.error('Error cargando claves de RdlS', err);
                this.onRdlSModeChange('INV_ALL');
            },
        });
    }

    onRdlSModeChange(value: RdlSMode) {
        this.rdlsMode.set(value);

        // ✅ Caso 1: Inventario · todas (sin filtro RdlS)
        if (value === 'INV_ALL') {
            this.rdlsRequest?.unsubscribe();
            this.clavesRutasSalud.set(null);  // null => "no aplicar filtro"
            return;                           // y NO pegamos al backend
        }

        // ✅ Caso 2: RdlS · todas o kit específico
        const kitParam = (value === 'RDLS_ALL') ? undefined : value;

        this.cargarClavesRdlS(kitParam);
    }

    protected override onTabActivated(): void {
        if (this.mostradoPorPrimeraVez === false) {
            this.mostradoPorPrimeraVez = true;
            this.cargarKitsAfterInit(); // default: inventario completo
        }
    }
    protected override onTabDeactivated(): void {
        // no-op
    }


} // class

function aplicarFactor(disponible: number, factor?: FactorUnidad): number {
    if (!factor) return disponible; // aún no cargado → muestra base (se actualizará cuando llegue)
    // en_dispensacion: 1/0, cantidad_fc: >0
    if ((factor.en_dispensacion ?? 0) === 1 && toNum(factor.cantidad_fc) > 0) {
        return aplicarFactorConversion(disponible, factor);
    }
    return disponible;
}

// ===== helpers =====
function toNum(v: any): number { const n = Number(v); return isFinite(n) ? n : 0; }
function safeStr(v: any): string | null { return v == null ? null : String(v); }
const TIJUANA_FORMATTER = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Tijuana',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
});

export function caducidadParaTabla(original: Inventario['caducidad'], fechaFormateada: string): string | null {
    if (!fechaRegistrada(original)) return null;
    if (typeof original !== 'string') return fechaFormateada;

    const texto = original.trim();
    const fechaCivil = /^(\d{4}-\d{2}-\d{2})(?:T00:00:00(?:\.000)?Z)?$/.exec(texto);
    if (fechaCivil) return fechaCivil[1];

    const tijuanaUtc = /^(\d{4}-\d{2}-\d{2})T(07|08):00:00(?:\.000)?Z$/.exec(texto);
    if (tijuanaUtc) {
        const instante = new Date(texto);
        if (!Number.isFinite(instante.getTime())) return fechaFormateada;
        const partes = Object.fromEntries(
            TIJUANA_FORMATTER.formatToParts(instante).map(p => [p.type, p.value])
        );
        const fechaTijuana = `${partes['year']}-${partes['month']}-${partes['day']}`;
        const esMedianocheTijuana =
            partes['hour'] === '00' && partes['minute'] === '00' && partes['second'] === '00';
        if (esMedianocheTijuana && fechaTijuana === tijuanaUtc[1]) {
            return fechaTijuana;
        }
    }

    return fechaFormateada;
}

function fechaRegistrada(valor: string | Date | null): boolean {
    if (valor instanceof Date) return Number.isFinite(valor.getTime());
    if (typeof valor !== 'string') return false;
    const texto = valor.trim();
    const iso = /^(\d{4})-(\d{2})-(\d{2})(?=$|[T ])/.exec(texto);
    const local = /^(\d{2})\/(\d{2})\/(\d{4})(?=$| )/.exec(texto);
    if (!iso && !local) return false;
    const [anio, mes, dia] = (iso ? iso.slice(1) : [local![3], local![2], local![1]]).map(Number);
    const fecha = new Date(Date.UTC(anio, mes - 1, dia));
    return fecha.getUTCFullYear() === anio && fecha.getUTCMonth() === mes - 1 && fecha.getUTCDate() === dia
        && (texto.length === 10 || (iso
            ? Number.isFinite(Date.parse(texto))
            : /^\d{2}\/\d{2}\/\d{4} (?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d$/.test(texto)));
}
function formatOrDefault(d: any, fallback: string) {
    // null/undefined/cadena vacía → fallback
    if (d == null || d === '') return fallback;

    // 🔸 Si ya es string, NO la toques: regresa tal cual
    if (typeof d === 'string') {
        const s = d.trim();
        if (!s || s.includes('NaN')) return fallback; // sanidad básica
        return s; // <-- sin convertir ni re-formatear
    }

    // 🔸 Si es un Date válido, formatea DD/MM/AAAA HH:mm:ss
    if (d instanceof Date && !isNaN(+d)) {
        const pad = (n: number) => String(n).padStart(2, '0');
        return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
    }

    // 🔸 Otros tipos (número Excel serial, etc.) → intenta como Date, si no, a string
    const maybe = new Date(d);
    if (!isNaN(+maybe)) {
        const pad = (n: number) => String(n).padStart(2, '0');
        return `${pad(maybe.getDate())}/${pad(maybe.getMonth() + 1)}/${maybe.getFullYear()} ${pad(maybe.getHours())}:${pad(maybe.getMinutes())}:${pad(maybe.getSeconds())}`;
    }

    return String(d);
}

function cleanLote(l?: string) {
    if (!l) return '';
    return l.replace(/[\/'']/g, '').slice(0, 20).trim();
}
function slicePartida(p?: string | number | null) {
    if (p == null) return null;
    if (typeof p === 'number') return String(p);
    const m = String(p).match(/\d{5,6}/);
    return m ? m[0] : String(p);
}

function formatExcelDate0(original: Inventario['caducidad'], fechaProyectada: string): string | null {
    if (!fechaRegistrada(original)) return null;

    const texto = typeof original === 'string' ? original.trim() : fechaProyectada;
    const isoCivil = /^(\d{4})-(\d{2})-(\d{2})(?:T00:00:00\.000Z)?$/.exec(texto);
    if (isoCivil) return `${isoCivil[3]}/${isoCivil[2]}/${isoCivil[1]} 00:00:00`;

    const fechaLocal = /^(\d{2})\/(\d{2})\/(\d{4})(?:\s+\d{2}:\d{2}:\d{2})?$/.exec(texto);
    if (fechaLocal) return `${fechaLocal[1]}/${fechaLocal[2]}/${fechaLocal[3]} 00:00:00`;

    // Mantener la representación histórica para timestamps con hora o desplazamiento.
    return texto;
}

