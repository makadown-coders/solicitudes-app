# Solicitudes / Abasto — Frontend (Angular) 🧭

[![Netlify Status](https://api.netlify.com/api/v1/badges/535335da-fd93-4921-a7b8-ec283ab42fda/deploy-status)](https://app.netlify.com/projects/imssb-bc/deploys)

Aplicación estatal de apoyo operativo para Recursos Humanos, Administración TI, Wishlist, Solicitudes y Abasto en IMSS-Bienestar Baja California.



![Browser baseline](https://img.shields.io/badge/browser%20baseline-March%202025%2B-1f7a1f)
![Policy](https://img.shields.io/badge/policy-release%20date%20based-0b57d0)

## Mapa funcional

| Área | Ruta | Alcance |
| --- | --- | --- |
| RH | `/rh` | Mi espacio laboral. Perfil institucional, adscripción o unidad de referencia, asistencia propia, vacaciones y consulta de saldos y justificación Excel para Oficina Central. |
| RH | `/rh-admin` | Padrón institucional, ficha laboral, adscripciones individuales y por lote, comisiones, expediente consolidado, supervisión directa, organigrama, control de asistencia y vacaciones. |
| RH | `/rh-admin/migracion-asistencias-2026` | Conciliación de asistencia histórica de 2026 antes de importarla. |
| TI | `/ti/usuarios`, `/ti/personas`, `/ti/inventario-equipos` | Administración de usuarios SSO, personas e inventario de equipos. |
| Wishlist | `/solicitud-unidad`, `/necesidades-unidad` | Captura de necesidades de primer nivel y consulta por unidad. La consulta también admite un CLUESIMB en la URL. |
| Solicitudes | `/solicitudes`, `/solicitudesv2` | Captura de solicitudes de insumos y flujo V2 con catálogo, selección, revisión y exportación. |
| Abasto | `/dashboard-abasto` | Resumen, citas, órdenes, existencias, Rutas de la Salud, balanceo y observación de demanda y cobertura. |
| Abasto | `/universos-abasto`, `/universos-abasto/:clues` | Universo de claves por hospital y análisis operativo de la unidad. |
| Abasto | `/cpm-config`, `/admin-kits`, `/homologos-config` | Configuración de CPM, kits y homologación. |
| Abasto | `/sacia/validador-layout` | Validación del layout de SACIA. |

### Recursos Humanos

- **Mi espacio laboral.** El usuario autenticado consulta sus datos institucionales y su adscripción. La interfaz enmascara identificadores en el perfil. El historial personal de asistencia y las fechas de vacaciones se consultan desde el portal.
- **Padrón y expediente.** RH administra datos institucionales, adscripciones, comisiones y contexto laboral. La búsqueda de unidades contempla nombre, CLUESIMB y unidades administrativas como Oficina Central. La ficha de trabajador y el expediente consolidado reúnen información de varias secciones.
- **Organigrama y jefaturas.** RH administra puestos, dependencia y ocupación. La supervisión directa se gestiona desde su propio flujo y se consulta junto con el contexto laboral.
- **Asistencia.** El personal prepara su lista mensual y descarga el formato institucional DOCX. RH da seguimiento a recepción y estado, consulta la matriz anual y exporta el reporte. La conciliación 2026 tiene su propia pantalla para revisar los datos históricos.
- **Vacaciones.** El registro se consulta por periodo y fechas. RH cuenta con bolsas y kárdex por persona, con consulta de movimientos y administración de registros. El portal presenta la información del propio trabajador. Para adscripciones elegibles de Oficina Central, la justificación usa la plantilla institucional de Excel y consulta los firmantes que resuelve el backend. El formulario valida periodo, fechas y saldo antes de generar el archivo.
- **Acceso.** El portal usa sesión SSO. La administración y la pantalla de migración tienen guard de RH. Los servicios del backend aplican el alcance institucional de cada operación. Los expedientes y exportaciones de asistencia o vacaciones contienen datos personales y se manejan en los canales institucionales correspondientes.

### Tecnologías de la Información

- **Usuarios y personas.** Los administradores globales de TI consultan las cuentas SSO y administran su relación con personas y roles dentro del alcance permitido por el backend.
- **Inventario.** Permite consultar, dar de alta y abrir la ficha de un equipo. La edición técnica cubre datos como serie, marca, modelo, IP, conexión y observaciones. El flujo de asignación se abre por separado y permite revisar el historial.
- **Edición.** Los diálogos de inventario protegen cambios sin guardar y conservan lo capturado si falla la operación. Si el backend detecta una edición concurrente, el usuario debe revisar los datos vigentes antes de reintentar.

### Wishlist y solicitudes

- **Primer nivel.** El flujo de necesidades utiliza catálogos APS y de programas preventivos. La disponibilidad de un programa puede depender de la unidad. El backend prepara la vista previa de Excel y registra el envío mediante la integración configurada.
- **Solicitudes V2.** La captura sigue el recorrido **Catálogo → Mi solicitud → Revisión**. Registrar cero o una cantidad positiva incorpora la clave. Borrar la cantidad en una clave seleccionada la deja pendiente. La selección se mantiene al cambiar filtros o página y admite operar sobre las coincidencias del filtro.
- **Solicitudes históricas.** El flujo de captura existente conserva el autocompletado, importación, exportación y enriquecimiento con CPM, kits y existencias disponibles según la unidad y sus flags.

### Abasto y análisis

| Ruta dentro de `/dashboard-abasto` | Uso |
| --- | --- |
| `/concentrado-primer-nivel` | Consolidar capturas Wishlist, revisar cobertura de unidades y exportar el detalle. La matriz de distribución usa la fecha de captura en `America/Tijuana` y genera hojas por jurisdicción. |
| `/solicitado-vs-surtido` | Conciliar necesidades del primer nivel con salidas por unidad y clave. Incluye vista por mes calendario o ventana móvil de 30 días ampliable hacia atrás, cobertura y sustituciones potenciales. |
| `/solicitado-vs-surtido-segundo-nivel` | Consultar el concentrado hospitalario con snapshots de solicitudes y salidas SAS de AZM, AZT y AZE. Presenta cobertura, conciliación, orígenes, claves sin solicitud observada, sustituciones potenciales y grupos CNIS. |
| `/radar-global`, `/radar-global-v2` | Revisar demanda, existencias, órdenes y señales de riesgo. V2 cruza unidad, clave y periodo. |
| `/existencias`, `/resumen-citas`, `/ordenes-pendientes`, `/ordenes-completadas` | Consultar cortes de inventario y seguimiento de órdenes y citas. |
| `/analisis/xclave`, `/analisis/balanceo`, `/analisis/balanceo-v2`, `/analisis/homologos` | Explorar datos por clave, propuestas de balanceo y equivalencias. |

Las solicitudes consolidadas representan necesidad capturada. Las salidas SAS sirven como evidencia de despacho y las existencias muestran cortes de las fuentes. En Radar V2 la cobertura proyectada puede incorporar órdenes pendientes. Los homólogos se presentan como sustituciones potenciales. El universo hospitalario 2027 permite buscar claves CNIS, incorporarlas, habilitarlas o deshabilitarlas por unidad y consultar el análisis operativo.

## Código y ejecución

- Angular 21 standalone con TypeScript, Signals, OnPush y Tailwind CSS. Las rutas se declaran en `src/app/app.routes.ts`, las pantallas viven en `src/app/features` y los contratos HTTP se consumen desde `src/app/services`.
- Node compatible con la CLI instalada en el repositorio: 20.19+ en la rama 20, 22.12+ en la rama 22 o 24+. El repositorio incluye `package-lock.json`.
- La URL base de la API se lee de `src/environments/environment*.ts`. Desarrollo apunta a `http://localhost:3000/api`. El entorno local permite omitir el flag de Wishlist de primer nivel mediante `bypassPrimerNivelWishlistFlag`. La configuración de producción mantiene el flag operativo.
- Netlify sirve el resultado estático de `dist/solicitudes-app/browser`. `netlify.toml` declara el fallback de rutas SPA a `index.html`.

```bash
npm ci
npm start
npm run build
npm test -- --watch=false --browsers=ChromeHeadless
```

La aplicación se sirve localmente en `http://localhost:4200`. Las pruebas del frontend usan Karma y requieren Chrome o Chromium accesible.

## Mantenimiento de seguridad y dependencias

- **Mantenimiento preventivo:** Se actualizaron dependencias directas y transitivas compatibles (`@angular/cdk`, `lucide-angular`, `lodash-es`, `postcss`, `tar`, `brace-expansion` y utilidades de red/build) para reducir la exposición a vulnerabilidades conocidas sin modificar la funcionalidad ni la arquitectura de la aplicación.
- **SheetJS (`xlsx`):** Actualizado de `0.18.5` a `0.20.3` mediante su distribución oficial (`cdn.sheetjs.com`), mitigando vulnerabilidades conocidas de la versión anterior. Los entornos de build/despliegue requieren acceso HTTPS saliente a `cdn.sheetjs.com`.
- **Reproducibilidad:** Se resolvieron conflictos previos de *peer dependencies*, logrando un árbol consistente que instala de forma limpia y reproducible con `npm ci` estándar (sin `--legacy-peer-deps`).
- **Validación:** Compilación de producción (`ng build`), regresión documental automatizada (importación/exportación Excel y contratos estructurales) y **aceptación funcional manual** reportada como satisfactoria por el usuario dentro del alcance probado (sin implicar cobertura manual exhaustiva ni compatibilidad universal).
- **Versión:** `package.json` normalizado a `5.0.2` (SemVer PATCH).
- **Riesgos residuales y mantenimiento futuro:** Permanecen pendientes actualizaciones que requieren ventanas coordinadas (actualización mayor/coordinada de Angular y herramientas de build como `piscina`, copias residuales de `minimatch` y la evaluación futura de una alternativa mantenida a `exceljs@4.4.0` / `uuid@8.3.2`).

## Notas de release

El borrador de la siguiente versión describe los cambios desde la última etiqueta y las comprobaciones de publicación. [RELEASE-DRAFT.md](RELEASE-DRAFT.md)

## Browser compatibility

Esta app esta orientada a navegadores con versiones lanzadas desde **marzo de 2025** en adelante.

Para reducir ambiguedad, una referencia practica aproximada es:
- Chrome: **134+**
- Edge: **134+**
- Firefox: **136+**
- Safari: **18.4+**

La referencia por numero puede cambiar con el tiempo; el criterio oficial es siempre la **fecha de lanzamiento (marzo 2025+)**.

> No se garantiza soporte en sistemas operativos fuera de mantenimiento (por ejemplo, Windows 7/8/8.1), incluso si el navegador instalado abre la aplicación.

---

## ✨ Características clave

- **Arquitectura moderna**: Angular 21+, **standalone components**, **signals**, **ChangeDetectionStrategy.OnPush**, **zoneless**.
- **Solicitudes**:
  - Captura tipo todo-list.
  - **Autocomplete enriquecido** (muestra existencias por unidad y banderas `_enKit`, `_cpm`).
- **KIT modal (`app-kit-modal`)**:
  - Inputs: `cluesimb`, `tituloUnidad`, `mostrarUnidadEnTitulo`, `inventarioDisponible`, `existingClaves`, `defaultQtyNoCpm`.
  - Outputs: `addToSolicitud(ArticuloSolicitud[])`, `close()`.
  - **Filtro por KIT** (dropdown) cuando existen códigos disponibles.
  - **Columnas dinámicas** por toggles: **AZM/AZE/AZT**, **Exist. unidad**, **Cant. sugerida**.
  - **Meses de cobertura** para recalcular el reorden sugerido.
  - **Copiar/CSV** exportan **exactamente lo visible** (mismas columnas/orden).
  - Tooltip de **descripción (130 chars)** en la clave.
  - Botón **“Seleccionar con CPM”** cambia a **“Selec. cant. sug. > 0”** cuando está visible “Existencias de la unidad”.
  - **Reglas de cantidad** al agregar: usa **CPM > 0**, si no **`reordenSug`**, si no **`defaultQtyNoCpm`** (y **nunca 0**).
- **Servicios**:
  - `ExistenciasTempService`: `GET /existencias-temp/by-unidad?cluesimb=...`, `POST /existencias-temp/init`, `POST /existencias-temp/batch`; **cache diario en memoria** hasta medianoche local.
  - `CpmService`: estado **por unidad**; métodos:  
    `ensureForCluesimb(cluesimb)`, `cpmsFor(cluesimb)`, `cpmsForImport(cluesimb)`, `cpmsForKit(cluesimb, kitCodigo$)`,  
    `getCpmForClave(clave, cluesimb?)`, `isClaveInKit(clave, cluesimb?)`, `getKitCountFor(cluesimb)`, `getKitCodigosFor(cluesimb)`;  
    mantiene API **legacy** (`cpms$`) para compatibilidad.
  - `FeatureFlagsService`: `GET /solicitudes-config/effective`, `GET /solicitudes-config/allowlist-unidades`, `PATCH /solicitudes-config`.
  - `TrazabilidadService`: `GET /trazabilidad`, `GET /trazabilidad/all-factores-conversion-v2`, `GET /factores/factor` (legacy).
- **Robustez**:
  - Getter `cluesimbActual` **defensivo** para evitar warnings de Angular.
  - **Bugs resueltos**:
    - Cantidades 0 al usar existencias por unidad → ahora respeta `defaultQtyNoCpm` y fuerza `≥ 1`.
    - Estado compartido entre rutas → **aislado por `cluesimb`**.

---

## 🧩 Estructura (extracto)

```
src/
  app/
    features/
      solicitudes/
        solicitudes.component.ts
        solicitudes.component.html
        kit-modal/
          kit-modal.component.ts
          kit-modal.component.html
        cpm-modal/
          cpm-modal.component.ts
          cpm-modal.component.html
      ... (otros módulos/tabs si aplica)
    services/
      existencias-temp.service.ts
      cpm.service.ts
      feature-flags.service.ts
      trazabilidad.service.ts
    models/
      ArticuloSolicitud.ts
      CpmUnionRow.ts
      CpmExpectedRow.ts
  environments/
    environment.ts        # URL base local de la API
styles.css                # Tailwind, utilidades y estilos globales
```

---

## 🔌 Integraciones de backend usadas

- **Artículos (PostgreSQL)**: `GET /api/articulos?q=...`
- **Artículos (mapa completo)**: `GET /api/articulos/all`
- **CPMs por unidad**: `GET /api/cpms/by-unidad?cluesimb=...`
- **CPMs esperados vs. unidad**: `GET /api/cpms/expected-vs?cluesimb=...`
- **Existencias temporales**: `GET /api/existencias-temp/by-unidad?cluesimb=...`
- **Trazabilidad**: `GET /api/trazabilidad?clave=...&cluesimb=...`
- **Factores de conversión**: `GET /api/trazabilidad/all-factores-conversion-v2`, `GET /api/factores/factor?clave=...&clues=...`
- **Feature flags**: `GET /api/solicitudes-config/effective?cluesimb=...&nivel=...`
- **Allowlist de unidades**: `GET /api/solicitudes-config/allowlist-unidades`

> La URL base vive en los archivos de entorno descritos arriba.

---

## 🧠 Uso en la UI (flujo básico)

1. **Selecciona la unidad** (`cluesimb`). El componente llama:
   - `cpmService.ensureForCluesimb(cluesimbActual)`
   - (opcional) `existenciasTempService.byUnidad(cluesimbActual)` para enriquecer autocomplete/KIT.
2. **Autocomplete** muestra:
   - Existencia de la unidad (si está disponible).
   - `_enKit` y `_cpm` para priorizar coincidencias útiles.
3. **Abrir KIT modal**:
   - Usa filtros y toggles para mostrar/ocultar **AZM/AZE/AZT**, **Exist. unidad**, **Cant. sugerida**.
   - Puedes filtrar por **código de KIT** si hay más de uno disponible.
   - Ajusta **meses de cobertura** para recalcular la **cantidad sugerida**.
   - Botón **“Seleccionar con CPM”** se convierte en **“Selec. cant. sug. > 0”** si está visible “Exist. unidad”.
   - **Copiar** o **CSV** → exportan **exactamente lo que ves**: mismas columnas y orden.
4. **Agregar al carrito/tabla**:
   - La cantidad se calcula con la regla: **CPM > reordenSug > defaultQtyNoCpm** (y se fuerza **≥ 1**).

---

## 🧱 Decisiones técnicas

- **Cache diario** hasta medianoche local para **existencias** (reduce latencia y carga del backend).
- **Estado por unidad (`cluesimb`)** en `CpmService` para aislar tabs/rutas y evitar “estado compartido fantasma”.
- **Compatibilidad**: se mantiene `cpms$` (legacy) para evitar refactors bruscos en componentes no migrados.
- **Precarga de factores de conversión** en `TrazabilidadService` para evitar latencia y múltiples llamadas al backend.

---

## ✅ Lista de verificación (QA)

- [ ] `cluesimbActual` definido antes de hacer llamadas (getter defensivo).
- [ ] Autocomplete muestra `_enKit` y `_cpm` correctamente.
- [ ] KIT modal:
  - [ ] Títulos y toggles renderizan columnas esperadas.
  - [ ] **Copiar/CSV** respetan columnas visibles.
  - [ ] Botón cambia a **“Selec. cant. sug. > 0”** si corresponde.
- [ ] Reglas de cantidad aplicadas (CPM > reordenSug > default; **≥ 1**).
- [ ] No aparecen cantidades 0 al agregar desde existencias por unidad.
- [ ] Cambiar de unidad **no** arrastra estado previo (aislado por `cluesimb`).

---

## 📋 Acerca de esta aplicación

Esta herramienta es un apoyo en piloto para capturar solicitudes de insumos médicos en **IMSS-Bienestar Baja California**.  
Facilita pedidos ordinarios y extraordinarios, con validaciones, precargas y exportación a Excel.  
**No reemplaza sistemas oficiales.**

| Rol | Nombre |
| --- | --- |
| **Coordinador Institucional del Proyecto** | Lic. Héctor Manuel Avelar Morales |
| **Referente Técnico-Operativo** *(Lineamientos de Abasto)* | Lic. Elia Del Carmen Rojas Villalas / Lic. Abril Núñez Madrid |
| **Diseño y Desarrollo Tecnológico** | Ing. Mario Arturo Serrano Flores |

<p align="center">© 2026 IMSS Bienestar – Baja California</p>


---

## 📄 Licencia

MIT
