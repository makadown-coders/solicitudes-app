import { Routes } from '@angular/router';
import { authGuard } from './core/auth/auth.guard';
import { rhAccessGuard } from './core/auth/rh-access.guard';
import { tiAdminGlobalGuard } from './core/auth/ti-admin-global.guard';
import { CargaMasivaComponent } from './features/carga-masiva/carga-masiva.component';
import { SolicitudesConfigComponent } from './features/solicitudes-config/solicitudes-config.component';
import { HomologosConfigComponent } from './features/homologos-config/homologos-config.component';

export const routes: Routes = [
  {
    path: 'dashboard-abasto-v2',
    loadComponent: () => import('./features/dashboard-abasto/dashboard-abasto.component')
      .then(m => m.DashboardAbastoComponent)
  },
  {
    path: 'cpms-dif',
    loadComponent: () => import('./features/cpms-dif/cpms-dif-page.component')
      .then(m => m.CpmsDifPageComponent)
  },
  {
    path: 'ib-onco',
    title: 'IB-ONCO',
    loadComponent: () => import('./features/ib-onco/ib-onco-page.component')
      .then(m => m.IbOncoPageComponent)
  },
  {
    path: 'dashboard-estatal',
    title: 'Dashboard Estatal',
    loadComponent: () => import('./features/dashboard-estatal/dashboard-estatal-shell.component')
      .then(m => m.DashboardEstatalShellComponent),
    children: [
      { path: '', pathMatch: 'full', redirectTo: 'resumen' },
      {
        path: 'resumen',
        title: 'Dashboard Estatal · Priorización',
        loadComponent: () => import('./features/dashboard-estatal/dashboard-estatal-page.component')
          .then(m => m.DashboardEstatalPageComponent)
      },
      {
        path: 'roadmap-backend',
        title: 'Dashboard Estatal · Roadmap Backend',
        loadComponent: () => import('./features/dashboard-estatal/backend-roadmap/dashboard-estatal-backend-roadmap.component')
          .then(m => m.DashboardEstatalBackendRoadmapComponent)
      },
      {
        path: 'jurisdicciones',
        title: 'Dashboard Estatal · Jurisdicciones',
        loadComponent: () => import('./features/dashboard-estatal/backend-roadmap/dashboard-estatal-backend-roadmap.component')
          .then(m => m.DashboardEstatalBackendRoadmapComponent)
      },
      {
        path: 'unidades',
        title: 'Dashboard Estatal · Unidades',
        loadComponent: () => import('./features/dashboard-estatal/backend-roadmap/dashboard-estatal-backend-roadmap.component')
          .then(m => m.DashboardEstatalBackendRoadmapComponent)
      },
      {
        path: 'ordenes-pendientes',
        title: 'Dashboard Estatal · Órdenes Pendientes',
        loadComponent: () => import('./features/dashboard-estatal/backend-roadmap/dashboard-estatal-backend-roadmap.component')
          .then(m => m.DashboardEstatalBackendRoadmapComponent)
      },
    ],
  },
  {
    path: 'poc-finanzas-ev-smi-sg',
    loadComponent: () => import('./features/poc-finanzas-ev-smi-sg/poc-finanzas-ev-smi-sg.component')
      .then(m => m.PocFinanzasEvSmiSgComponent)
  },
  {
    path: 'solicitudes',
    loadComponent: () => import('./layout/layout/layout.component')
      .then(m => m.LayoutComponent)
  },
  {
    path: 'solicitudesv2',
    title: 'Solicitudes V2 · Sandbox',
    loadComponent: () => import('./features/solicitudes-v2/solicitudes-v2-page.component')
      .then(m => m.SolicitudesV2PageComponent)
  },
  {
    path: 'solicitud-unidad',
    loadComponent: () => import('./layout/layout/layout.component')
      .then(m => m.LayoutComponent)
  },
  {
    path: 'necesidades-unidad',
    title: 'Primer Nivel · Necesidades de mi unidad',
    loadComponent: () => import('./features/necesidades-unidad/necesidades-unidad.component')
      .then(m => m.NecesidadesUnidadComponent)
  },
  {
    path: 'necesidades-unidad/:cluesimb',
    title: 'Primer Nivel · Necesidades de mi unidad',
    loadComponent: () => import('./features/necesidades-unidad/necesidades-unidad.component')
      .then(m => m.NecesidadesUnidadComponent)
  },
  {
    path: 'solicitudv1',
    loadComponent: () => import('./features/solicitudes/solicitudes.component')
      .then(m => m.SolicitudesComponent)
  },
  {
    path: 'home',
    loadComponent: () => import('./features/home/home.component')
      .then(m => m.HomeComponent)
  },
  {
    path: 'carga-masiva-movimientos',
    loadComponent: () => import('./features/carga-masiva/carga-masiva.component')
      .then(m => m.CargaMasivaComponent)
  },
  {
    path: 'carga-masiva-existencias',
    loadComponent: () => import('./features/carga-masiva/carga-existencias.component')
      .then(m => m.CargaExistenciasComponent)
  },
  {
    path: 'carga-masiva-reportes-cpm',
    loadComponent: () => import('./features/carga-masiva/carga-reportes-cpm.component')
      .then(m => m.CargaReportesCpmComponent)
  },
  {
    path: 'carga-masiva-citas',
    loadComponent: () => import('./features/carga-masiva/carga-citas.component')
      .then(m => m.CargaCitasComponent)
  },
  {
    path: 'cpm-config',
    title: 'CPM por unidad (BC)',
    loadComponent: () => import('./features/cpm-editor/cpm-editor.component').then(m => m.CpmEditorComponent)
  },
  {
    path: 'articulos-admin',
    title: 'Catalogo de articulos',
    loadComponent: () =>
      import('./features/articulos-admin/articulos-admin.component')
        .then(m => m.ArticulosAdminComponent)
  },
  {
    path: 'homologos-config',
    title: 'Claves alternativas / Homologos',
    loadComponent: () => import('./features/homologos-config/homologos-config.component')
      .then(m => m.HomologosConfigComponent)
  },
  {
    path: 'universos-abasto',
    title: 'Universos de Abasto',
    loadComponent: () => import('./features/universos-abasto/universos-abasto.component')
      .then(m => m.UniversosAbastoComponent)
  },
  {
    path: 'universos-abasto/:clues',
    title: 'Universos de Abasto',
    loadComponent: () => import('./features/universos-abasto/universos-abasto.component')
      .then(m => m.UniversosAbastoComponent)
  },
  { // TODO: Refactorizar este componente
    path: 'admin-kits',
    loadComponent: () => import('./features/kits/admin-kits/admin-kits.component')
      .then(m => m.AdminKitsComponent)
  },
  {
    path: 'carga-masiva-kits',
    loadComponent: () => import('./features/kits/kits-import/kits-import.component')
      .then(m => m.KitsImportComponent)
  },
  {
    path: 'carga-masiva-cpm-kits',
    loadComponent: () =>
      import('./features/carga-masiva/carga-cpm-kits.component')
        .then(m => m.CargaCpmKitsComponent)
  },
  {
    path: 'carga-masiva-cpm-1er-nivel',
    loadComponent: () =>
      import('./features/carga-masiva/carga-cpms-1er-nivel.component')
        .then(m => m.CargaCpms1erNivelComponent)
  },
  { path: 'solicitudes-config', component: SolicitudesConfigComponent },
  {
    path: 'sacia',
    children: [
      {
        path: 'validador-layout',
        title: 'SACIA · Validador de Layout',
        loadComponent: () =>
          import('./features/sacia/validador-layout/validador-layout.component')
            .then(m => m.ValidadorLayoutComponent)
      },
    ],
  },

  // Nueva versión del dashboard de abasto
  {
    path: 'dashboard-abasto',
    loadComponent: () => import('./features/dashboard-abasto/dashboard-shell.component')
      .then(m => m.DashboardShellComponent),
    children: [
      { path: '', pathMatch: 'full', redirectTo: 'resumen' },
      {
        path: 'resumen',
        loadComponent: () => import('./features/dashboard-abasto/resumen/resumen.component')
          .then(m => m.ResumenComponent),
        title: 'Dashboard Abasto · Resumen'
      },
      {
        path: 'analisis',
        children: [
          { path: '', pathMatch: 'full', redirectTo: 'xclave' },

          {
            path: 'xclave',
            loadComponent: () => import('./features/dashboard-abasto/existencias/existencias-x-clave/existencias-x-clave.component')
              .then(m => m.ExistenciasXClaveComponent),
            title: 'Dashboard Abasto · Análisis · xClave'
          },
          {
            path: 'balanceo',
            loadComponent: () => import('./features/dashboard-abasto/existencias/balanceo-sugerencias/balanceo-sugerencias.component')
              .then(m => m.BalanceoSugerenciasComponent),
            title: 'Dashboard Abasto · Análisis · Balanceo'
          },
          {
            path: 'balanceo-v2',
            loadComponent: () => import('./features/dashboard-abasto/existencias/balanceo-v2/balanceo-v2.component')
              .then(m => m.BalanceoV2Component),
            title: 'Dashboard Abasto · Análisis · Balanceo V2'
          },
          {
            path: 'homologos',
            loadComponent: () => import('./features/dashboard-abasto/existencias/existencias-homologos/existencias-homologos.component')
              .then(m => m.ExistenciasHomologosComponent),
            title: 'Dashboard Abasto · Análisis · Homologos'
          },
        ]
      },
      {
        path: 'ordenes-completadas',
        loadComponent: () => import('./features/dashboard-abasto/proveedores/proveedores.component')
          .then(m => m.ProveedoresComponent),
        title: 'Dashboard Abasto · Ordenes Completadas'
      },
      {
        path: 'ordenes-pendientes',
        loadComponent: () => import('./features/dashboard-abasto/citas-pendientes/citas-pendientes.component')
          .then(m => m.OrdenesPendientesComponent),
        title: 'Dashboard Abasto · Ordenes Pendientes'
      },
      /*   {
           path: 'resumen-citas',
           loadComponent: () => import('./features/dashboard-abasto/resumen-citas/resumen-citas.component')
             .then(m => m.ResumenCitasComponent),
           title: 'Dashboard Abasto · Resumen Citas'
         },*/
      {
        path: 'existencias',
        loadComponent: () => import('./features/dashboard-abasto/inventario-tab/inventario-tab.component')
          .then(m => m.InventarioTabComponent),
        title: 'Dashboard Abasto · Existencias'
      },
      {
        path: 'rdls',
        loadComponent: () => import('./features/dashboard-abasto/rdls/rdls.component')
          .then(m => m.RdlSComponent),
        title: 'RdlS'
      },
      {
        path: 'rdls-primer-nivel',
        loadComponent: () => import('./features/dashboard-abasto/rdls/rdls-primer-nivel.component')
          .then(m => m.RdlsPrimerNivelComponent),
        title: 'RdlS - Primer Nivel'
      },
      {
        path: 'solicitudes',
        loadComponent: () => import('./features/dashboard-abasto/solicitudes/solicitudes-tab.component')
          .then(m => m.SolicitudesTabComponent),
        title: 'Dashboard Abasto · Solicitudes (bitácora)'
      },
      {
        path: 'radar-global',
        loadComponent: () => import('./features/dashboard-abasto/radar-global/radar-global.component')
          .then(m => m.RadarGlobalComponent),
        title: 'Dashboard Abasto - Radar Global'
      },
      {
        path: 'radar-global-v2',
        loadComponent: () => import('./features/dashboard-abasto/radar-global-v2/radar-global-v2.component')
          .then(m => m.RadarGlobalV2Component),
        title: 'Dashboard Abasto - Radar de demanda y cobertura'
      },
      {
        path: 'solicitado-vs-surtido',
        loadComponent: () => import('./features/dashboard-abasto/solicitado-vs-surtido/surtimiento.component').then(m => m.SurtimientoComponent),
        title: 'Solicitado vs. surtido SAS'
      },
      {
        path: 'concentrado-segundo-nivel',
        loadComponent: () => import('./features/dashboard-abasto/concentrado-segundo-nivel/concentrado-segundo-nivel.component')
          .then(m => m.ConcentradoSegundoNivelComponent),
        title: 'Dashboard Abasto - Concentrado de Segundo Nivel'
      },
      {
        path: 'solicitado-vs-surtido-segundo-nivel',
        loadComponent: () => import('./features/dashboard-abasto/solicitado-vs-surtido-segundo-nivel/surtimiento-segundo-nivel.component')
          .then(m => m.SurtimientoSegundoNivelComponent),
        title: 'Dashboard Abasto - Solicitado vs. Surtido Segundo Nivel'
      },
      {
        path: 'concentrado-primer-nivel',
        loadComponent: () => import('./features/dashboard-abasto/concentrado-primer-nivel/concentrado-primer-nivel.component')
          .then(m => m.ConcentradoPrimerNivelComponent),
        title: 'Dashboard Abasto - Concentrado de Primer Nivel'
      },
      {
        path: 'radar-desabasto',
        loadComponent: () => import('./features/dashboard-abasto/radar-abasto/radar-abasto.component')
          .then(m => m.RadarAbastoComponent),
        title: 'Dashboard Abasto - Radar de Riesgo de Desabasto'
      },
      {
        path: 'ib-onco',
        title: 'IB-ONCO',
        loadComponent: () => import('./features/ib-onco/ib-onco-page.component')
          .then(m => m.IbOncoPageComponent)
      },
      {
        path: 'acerca',
        loadComponent: () => import('./features/dashboard-abasto/acerca/acerca.component')
          .then(m => m.AcercaComponent),
        title: 'Dashboard Abasto · Acerca de'
      },
    ],
  },
  {
    path: 'login',
    title: 'Acceso al sistema',
    loadComponent: () => import('./features/auth/login/login-page.component')
      .then(m => m.LoginPageComponent),
  },
  {
    path: 'mi-cuenta',
    title: 'Mi cuenta',
    canActivate: [authGuard],
    children: [
      { path: '', pathMatch: 'full', redirectTo: 'cambiar-password' },
      {
        path: 'cambiar-password',
        title: 'Mi cuenta · Cambiar contraseña',
        loadComponent: () =>
          import('./features/auth/change-password/change-password-page.component').then(
            m => m.ChangePasswordPageComponent
          ),
      },
    ],
  },
  {
    path: 'rh',
    title: 'Mi espacio laboral',
    canActivate: [authGuard],
    loadComponent: () => import('./features/rh/rh-employee-portal.component')
      .then(m => m.RhEmployeePortalComponent),
  },
  {
    path: 'rh-admin',
    title: 'Recursos Humanos · Administración',
    canActivate: [authGuard, rhAccessGuard],
    loadComponent: () => import('./features/rh/rh-shell.component')
      .then(m => m.RhShellComponent),
  },
  {
    path: 'rh-admin/migracion-asistencias-2026',
    title: 'RH · Conciliación temporal de asistencias 2026',
    canActivate: [authGuard, rhAccessGuard],
    loadComponent: () => import('./features/rh/asistencia/rh-migracion-asistencias-2026.component')
      .then(m => m.RhMigracionAsistencias2026Component),
  },
  {
    path: 'ti',
    title: 'Administración TI',
    canActivate: [authGuard, tiAdminGlobalGuard],
    loadComponent: () => import('./features/ti/ti-shell.component')
      .then(m => m.TiShellComponent),
    children: [
      { path: '', pathMatch: 'full', redirectTo: 'usuarios' },
      {
        path: 'usuarios',
        title: 'Administración TI · Usuarios SSO',
        loadComponent: () => import('./features/ti/usuarios/ti-usuarios-page.component')
          .then(m => m.TiUsuariosPageComponent),
      },
      {
        path: 'personas',
        title: 'Administración TI · Personas',
        loadComponent: () => import('./features/ti/personas/ti-personas-page.component')
          .then(m => m.TiPersonasPageComponent),
      },
      {
        path: 'inventario-equipos',
        title: 'Administración TI · Inventario de Equipos',
        loadComponent: () => import('./features/ti/inventario-equipos/ti-inventario-equipos-page.component')
          .then(m => m.TiInventarioEquiposPageComponent),
      },
    ],
  },
  { path: '', redirectTo: '/home', pathMatch: 'full' },
  { path: '**', redirectTo: '/home' },
];
