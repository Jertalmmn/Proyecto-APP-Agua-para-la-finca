let chartInstance = null;
let casosGuardados = [];
let sesionActual = null;
let casoActualId = null;
let casoActualCanManage = true;
let usuariosDisponibles = [];

document.addEventListener('DOMContentLoaded', () => {
    const selectCanton = document.getElementById('canton');
    const selectDistrito = document.getElementById('distrito');
    const btnCalcular = document.getElementById('btnCalcular');
    const btnUbicacion = document.getElementById('btnUbicacion');
    const btnGuardarCaso = document.getElementById('btnGuardarCaso');
    const btnExportarCasos = document.getElementById('btnExportarCasos');
    const loginForm = document.getElementById('loginForm');
    const loginError = document.getElementById('loginError');
    const btnLogin = document.getElementById('btnLogin');
    const btnCerrarSesion = document.getElementById('btnCerrarSesion');
    const formCrearUsuario = document.getElementById('formCrearUsuario');
    let limitesAdministrativosPromise = null;

    setupToggles();
    setupModoTecnico();
    setupTabs();
    setupIlustracionFinca();
    setupDatosInforme();
    renderizarListaCasos();

    function actualizarDistritos(distritoInicial) {
        const canton = selectCanton.value;
        const distritos = Calculator.distritosPorCanton[canton] || [];
        const distritoActual = distritoInicial === undefined ? selectDistrito.value : distritoInicial;

        selectDistrito.innerHTML = '';
        const placeholder = document.createElement('option');
        placeholder.value = '';
        placeholder.textContent = 'Seleccione un distrito';
        selectDistrito.appendChild(placeholder);

        distritos.forEach(dist => {
            const opt = document.createElement('option');
            const claveLimpia = dist.toLowerCase()
                .normalize("NFD").replace(/[\u0300-\u036f]/g, "")
                .replace(/\s+/g, '_');

            opt.value = claveLimpia;
            opt.textContent = dist;
            selectDistrito.appendChild(opt);
        });

        const distritoExiste = distritos.some(dist => {
            const clave = dist.toLowerCase()
                .normalize("NFD").replace(/[\u0300-\u036f]/g, "")
                .replace(/\s+/g, '_');
            return clave === distritoActual;
        });

        if (distritoExiste) selectDistrito.value = distritoActual;
        else if (distritoInicial === '') selectDistrito.value = '';
        else if (distritos.length > 0) selectDistrito.selectedIndex = 1;

        actualizarBadgeConfianza();
    }

    function actualizarBadgeConfianza() {
        const distText = selectDistrito.value
            ? selectDistrito.options[selectDistrito.selectedIndex]?.text || ''
            : '';
        const badge = document.getElementById('badgeConfianza');
        if (badge) {
            const cantonText = selectCanton.options[selectCanton.selectedIndex]?.text || '';
            badge.textContent = `IMN / FAO: ${distText || `Cantón ${cantonText}`}`;
        }
    }

    function cargarLimitesAdministrativos() {
        if (!limitesAdministrativosPromise) {
            limitesAdministrativosPromise = fetch('./data/district-boundaries.json')
                .then(response => {
                    if (!response.ok) {
                        throw new Error(`No se pudieron cargar los límites administrativos (${response.status}).`);
                    }
                    return response.json();
                })
                .then(limites => {
                    if (!limites || !limites.cantones || !Array.isArray(limites.districts)) {
                        throw new Error('El archivo de límites administrativos tiene un formato inválido.');
                    }
                    return limites;
                })
                .catch(error => {
                    limitesAdministrativosPromise = null;
                    throw error;
                });
        }

        return limitesAdministrativosPromise;
    }

    selectCanton.addEventListener('change', () => actualizarDistritos());
    selectDistrito.addEventListener('change', actualizarBadgeConfianza);

    actualizarDistritos('nicoya');

    // BOTÓN CALCULAR BALANCE: ÚNICO DISPARADOR DE LA GRÁFICA Y CÁLCULOS
    btnCalcular.addEventListener('click', () => {
        if (!ejecutarCalculo()) return;
        const tabResultados = document.getElementById('tab-resultados');
        tabResultados.click();
        tabResultados.focus();
    });

    document.getElementById('tipoGanado').addEventListener('change', (e) => {
        const tasa = Calculator.tasasGanado[e.target.value] || 50;
        document.getElementById('lblDotacionOficial').textContent = tasa;
    });

    btnGuardarCaso.addEventListener('click', async () => {
        const nombreFinca = document.getElementById('nombreFinca').value.trim() || "Finca sin nombre";
        const request = {
            id: casoActualCanManage ? casoActualId : null,
            nombre: nombreFinca,
            fecha: new Date().toLocaleDateString('es-CR'),
            params: capturarParametrosActuales()
        };

        btnGuardarCaso.disabled = true;
        try {
            const response = await fetch('/api/cases', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(request)
            });
            if (response.status === 401) {
                mostrarPantallaAcceso('La sesión venció. Inicia sesión de nuevo.');
                return;
            }
            if (!response.ok) {
                throw new Error(response.status === 403
                    ? 'No tienes permiso para modificar esta finca.'
                    : response.status === 409
                        ? 'Ya existe una finca con ese nombre bajo el mismo propietario.'
                        : `El servidor rechazó el caso (${response.status}).`);
            }

            const savedCase = await response.json();
            casoActualId = savedCase.id;
            casoActualCanManage = true;
            setCaseReadOnly(false);
            actualizarTextoGuardarCaso();
            await cargarCasosServidor();
            alert(`¡Caso "${nombreFinca}" guardado en el servidor!`);
        } catch (error) {
            console.error('No se pudo guardar el caso.', error);
            alert(`No se pudo guardar el caso: ${error.message}`);
        } finally {
            btnGuardarCaso.disabled = false;
        }
    });

    btnExportarCasos.addEventListener('click', () => {
        const blob = new Blob([JSON.stringify(casosGuardados, null, 2)], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `Respaldo_Casos_CosechaAgua_${new Date().toISOString().slice(0,10)}.json`;
        a.click();
    });

    formCrearUsuario.addEventListener('submit', async event => {
        event.preventDefault();
        const message = document.getElementById('usuariosMensaje');
        const username = document.getElementById('nuevoUsuario').value.trim();
        const password = document.getElementById('nuevaContrasena').value;
        try {
            const response = await fetch('/api/users', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ username, password })
            });
            if (response.status === 409) throw new Error('Ya existe una cuenta con ese nombre.');
            if (!response.ok) throw new Error(`No se pudo crear el usuario (${response.status}).`);
            formCrearUsuario.reset();
            message.textContent = `Se creó la cuenta ${username}.`;
            message.className = 'mt-3 min-h-5 text-sm text-emerald-800';
            await cargarUsuariosServidor();
        } catch (error) {
            message.textContent = error.message;
            message.className = 'mt-3 min-h-5 text-sm text-rose-700';
        }
    });

    btnUbicacion.addEventListener('click', () => {
        const estadoUbicacion = document.getElementById('estadoUbicacion');
        if (!navigator.geolocation) {
            const mensaje = "Este navegador no permite obtener la ubicación GPS.";
            estadoUbicacion.textContent = mensaje;
            alert(mensaje);
            return;
        }

        btnUbicacion.disabled = true;
        estadoUbicacion.textContent = "Solicitando ubicación actual...";

        navigator.geolocation.getCurrentPosition(
            async (posicion) => {
                const { latitude, longitude, accuracy } = posicion.coords;
                if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) {
                    const mensaje = "El GPS devolvió coordenadas inválidas; no se cambió la ubicación seleccionada.";
                    estadoUbicacion.textContent = mensaje;
                    alert(mensaje);
                    btnUbicacion.disabled = false;
                    return;
                }

                estadoUbicacion.textContent = "Ubicación recibida; identificando cantón y distrito localmente...";
                try {
                    const limites = await cargarLimitesAdministrativos();
                    const ubicacion = Calculator.encontrarUbicacionGPS(latitude, longitude, limites);
                    if (!ubicacion) {
                        const mensaje = "No se encontró la ubicación dentro de los límites de los cantones disponibles; no se cambió la selección.";
                        estadoUbicacion.textContent = mensaje;
                        alert(mensaje);
                        return;
                    }

                    selectCanton.value = ubicacion.canton;
                    actualizarDistritos(ubicacion.distrito || '');
                    const cantonText = selectCanton.options[selectCanton.selectedIndex]?.text || ubicacion.canton;
                    const precision = Number.isFinite(accuracy) ? ` (precisión ±${Math.round(accuracy)} m)` : '';
                    if (ubicacion.distrito) {
                        const distritoText = selectDistrito.options[selectDistrito.selectedIndex]?.text || ubicacion.distrito;
                        estadoUbicacion.textContent = `GPS detectó ${distritoText}, cantón ${cantonText}, ${latitude.toFixed(5)}, ${longitude.toFixed(5)}${precision}.`;
                    } else {
                        estadoUbicacion.textContent = `Cantón ${cantonText} detectado, pero no se pudo identificar el distrito con los límites disponibles. Selecciónalo manualmente${precision}.`;
                    }
                } catch (error) {
                    console.error("No se pudieron resolver los límites administrativos para GPS.", error);
                    const mensaje = "No se pudieron cargar los límites administrativos; no se cambió la selección. Inténtalo de nuevo más tarde.";
                    estadoUbicacion.textContent = mensaje;
                    alert(mensaje);
                } finally {
                    btnUbicacion.disabled = false;
                }
            },
            (error) => {
                btnUbicacion.disabled = false;
                let mensaje;
                switch (error.code) {
                    case 1:
                        mensaje = "Permiso de ubicación denegado. Habilítalo en la configuración del navegador.";
                        break;
                    case 2:
                        mensaje = "No se pudo determinar la ubicación. Revisa la señal del dispositivo e inténtalo de nuevo.";
                        break;
                    case 3:
                        mensaje = "La solicitud de ubicación tardó demasiado. Inténtalo nuevamente.";
                        break;
                    default:
                        mensaje = "Ocurrió un error al obtener la ubicación GPS.";
                        break;
                }
                estadoUbicacion.textContent = mensaje;
                alert(mensaje);
            },
            { enableHighAccuracy: true, timeout: 10000, maximumAge: 0 }
        );
    });

    loginForm.addEventListener('submit', async (event) => {
        event.preventDefault();
        loginError.textContent = '';
        btnLogin.disabled = true;

        try {
            const response = await fetch('/api/auth/login', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    usuario: document.getElementById('loginUsuario').value,
                    contrasena: document.getElementById('loginContrasena').value
                })
            });

            if (response.status === 401) {
                loginError.textContent = 'Usuario o contraseña incorrectos.';
                return;
            }
            if (response.status === 503) {
                loginError.textContent = 'La autenticación no está configurada en este servidor.';
                return;
            }
            if (!response.ok) {
                throw new Error(`El servidor respondió ${response.status}.`);
            }

            const session = await response.json();
            sesionActual = session;
            await cargarCasosServidor();
            await cargarShareRecipientsServidor();
            if (session.isAdmin) await cargarUsuariosServidor();
            mostrarAplicacion(session);
            loginForm.reset();
        } catch (error) {
            console.error('No se pudo iniciar sesión.', error);
            loginError.textContent = 'No se pudo iniciar sesión. Revisa la conexión con el servidor e inténtalo de nuevo.';
        } finally {
            btnLogin.disabled = false;
        }
    });

    btnCerrarSesion.addEventListener('click', async () => {
        btnCerrarSesion.disabled = true;
        try {
            const response = await fetch('/api/auth/logout', { method: 'POST' });
            if (!response.ok && response.status !== 401) {
                throw new Error(`El servidor respondió ${response.status}.`);
            }

            casosGuardados = [];
            sesionActual = null;
            casoActualId = null;
            casoActualCanManage = true;
            renderizarListaCasos();
            mostrarPantallaAcceso('');
            loginForm.reset();
        } catch (error) {
            console.error('No se pudo cerrar la sesión.', error);
            alert('No se pudo cerrar la sesión. Inténtalo de nuevo.');
        } finally {
            btnCerrarSesion.disabled = false;
        }
    });

    async function verificarSesion() {
        try {
            const response = await fetch('/api/auth/session');
            if (!response.ok) {
                throw new Error(`El servidor respondió ${response.status}.`);
            }

            const session = await response.json();
            if (!session.authenticated) {
                mostrarPantallaAcceso('');
                return;
            }

            sesionActual = session;
            await cargarCasosServidor();
            await cargarShareRecipientsServidor();
            if (session.isAdmin) await cargarUsuariosServidor();
            mostrarAplicacion(session);
        } catch (error) {
            console.error('No se pudo verificar la sesión.', error);
            mostrarPantallaAcceso('No se pudo conectar con el servidor. Inténtalo de nuevo.');
        }
    }

    void verificarSesion();
});

function mostrarPantallaAcceso(mensaje) {
    sesionActual = null;
    casoActualId = null;
    casoActualCanManage = true;
    setCaseReadOnly(false);
    actualizarTextoGuardarCaso();
    document.getElementById('tab-usuarios').hidden = true;
    const appShell = document.getElementById('appShell');
    appShell.hidden = true;
    appShell.inert = true;
    appShell.setAttribute('aria-hidden', 'true');
    document.getElementById('loginOverlay').hidden = false;
    document.getElementById('loginError').textContent = mensaje;
    document.getElementById('loginUsuario').focus();
}

function mostrarAplicacion(session) {
    const appShell = document.getElementById('appShell');
    appShell.hidden = false;
    appShell.inert = false;
    appShell.removeAttribute('aria-hidden');
    document.getElementById('loginOverlay').hidden = true;
    document.getElementById('usuarioActual').textContent = `Sesión: ${session.username}${session.isAdmin ? ' · Administrador' : ''}`;
    document.getElementById('tab-usuarios').hidden = !session.isAdmin;
    document.getElementById('panel-usuarios').hidden = true;
    document.getElementById('tab-parametros').click();
    actualizarTextoGuardarCaso();
    ejecutarCalculo();
}

async function cargarCasosServidor() {
    const response = await fetch('/api/cases');
    if (response.status === 401) {
        mostrarPantallaAcceso('La sesión venció. Inicia sesión de nuevo.');
        throw new Error('La sesión ya no está autenticada.');
    }
    if (!response.ok) {
        throw new Error(`No se pudieron cargar los casos (${response.status}).`);
    }

    casosGuardados = await response.json();
    renderizarListaCasos();
}

function capturarParametrosActuales() {
    return {
        nombreFinca: document.getElementById('nombreFinca').value,
        canton: document.getElementById('canton').value,
        distrito: document.getElementById('distrito').value,
        escenarioClima: document.getElementById('escenarioClima').value,
        areaTecho: document.getElementById('areaTecho').value,
        capacidadTanque: document.getElementById('capacidadTanque').value,
        material: document.getElementById('material').value,
        checkAnimales: document.getElementById('checkAnimales').checked,
        tipoGanado: document.getElementById('tipoGanado').value,
        cabezasBovinos: document.getElementById('cabezasBovinos').value,
        aguaLimpieza: document.getElementById('aguaLimpieza').value,
        checkCultivo: document.getElementById('checkCultivo').checked,
        tipoCultivo: document.getElementById('tipoCultivo').value,
        etapaFenologica: document.getElementById('etapaFenologica').value,
        areaCultivo: document.getElementById('areaCultivo').value,
        sistemaRiego: document.getElementById('sistemaRiego').value,
        checkAzolla: document.getElementById('checkAzolla').checked,
        areaAzolla: document.getElementById('areaAzolla').value,
        laminaAzolla: document.getElementById('laminaAzolla').value,
        fraccionAzolla: document.getElementById('fraccionAzolla').value,
        evaporacionAzolla: document.getElementById('evaporacionAzolla').value,
        infiltracionAzolla: document.getElementById('infiltracionAzolla').value,
        rangoAnios: document.getElementById('rangoAnios').value,
        datosInforme: leerCamposInforme()
    };
}

function cargarCaso(id) {
    const caso = casosGuardados.find(c => c.id === id);
    if (!caso) return;
    const p = caso.params || {};
    casoActualId = caso.id;
    casoActualCanManage = Boolean(caso.canManage);

    document.getElementById('nombreFinca').value = p.nombreFinca || "";
    document.getElementById('canton').value = p.canton || "nicoya";
    document.getElementById('canton').dispatchEvent(new Event('change'));
    document.getElementById('distrito').value = p.distrito || "";
    document.getElementById('escenarioClima').value = p.escenarioClima || "tipico";
    document.getElementById('areaTecho').value = p.areaTecho ?? 150;
    document.getElementById('capacidadTanque').value = p.capacidadTanque ?? 10;
    document.getElementById('material').value = p.material || "0.90";
    
    document.getElementById('checkAnimales').checked = p.checkAnimales ?? true;
    document.getElementById('checkAnimales').dispatchEvent(new Event('change'));
    document.getElementById('tipoGanado').value = p.tipoGanado || "bovino_carne";
    document.getElementById('cabezasBovinos').value = p.cabezasBovinos ?? 10;
    document.getElementById('aguaLimpieza').value = p.aguaLimpieza ?? 50;
    
    document.getElementById('checkCultivo').checked = p.checkCultivo ?? true;
    document.getElementById('checkCultivo').dispatchEvent(new Event('change'));
    document.getElementById('tipoCultivo').value = p.tipoCultivo || "pasto";
    document.getElementById('etapaFenologica').value = p.etapaFenologica || "media";
    document.getElementById('areaCultivo').value = p.areaCultivo ?? 1000;
    document.getElementById('sistemaRiego').value = p.sistemaRiego || "0.85";
    
    document.getElementById('checkAzolla').checked = p.checkAzolla ?? false;
    document.getElementById('checkAzolla').dispatchEvent(new Event('change'));
    document.getElementById('areaAzolla').value = p.areaAzolla ?? 10;
    document.getElementById('laminaAzolla').value = p.laminaAzolla ?? 0.15;
    document.getElementById('fraccionAzolla').value = p.fraccionAzolla ?? 1;
    document.getElementById('evaporacionAzolla').value = p.evaporacionAzolla !== undefined ? p.evaporacionAzolla : 6;
    document.getElementById('infiltracionAzolla').value = p.infiltracionAzolla ?? 0;

    document.getElementById('rangoAnios').value = p.rangoAnios || 1;

    restaurarCamposInforme(p.datosInforme);
    setCaseReadOnly(!casoActualCanManage);
    actualizarTextoGuardarCaso();
    actualizarIlustracionFinca();
    ejecutarCalculo();
}

function setCaseReadOnly(readOnly) {
    document.querySelectorAll('#calcForm input, #calcForm select, #calcForm textarea').forEach(field => {
        if (readOnly) {
            if (field.dataset.caseWasDisabled === undefined) {
                field.dataset.caseWasDisabled = String(field.disabled);
            }
            field.disabled = true;
            field.setAttribute('aria-readonly', 'true');
        } else {
            if (field.dataset.caseWasDisabled !== undefined) {
                field.disabled = field.dataset.caseWasDisabled === 'true';
                delete field.dataset.caseWasDisabled;
            }
            field.removeAttribute('aria-readonly');
        }
    });
}

function actualizarTextoGuardarCaso() {
    const button = document.getElementById('btnGuardarCaso');
    const label = casoActualId && !casoActualCanManage
        ? 'Guardar una copia en mis casos'
        : casoActualId
            ? 'Guardar cambios en esta finca'
            : 'Guardar Caso Actual';
    const icon = button.querySelector('i');
    button.textContent = '';
    if (icon) button.appendChild(icon);
    button.append(` ${label}`);
}

function leerCamposInforme() {
    const datos = {};
    document.querySelectorAll('[data-case-field]').forEach(campo => {
        datos[campo.id] = campo.type === 'checkbox' ? campo.checked : campo.value;
    });
    return datos;
}

function restaurarCamposInforme(datos) {
    if (!datos || typeof datos !== 'object') return;

    Object.entries(datos).forEach(([id, value]) => {
        const campo = document.getElementById(id);
        if (!campo || !campo.hasAttribute('data-case-field')) return;

        if (campo.type === 'checkbox') campo.checked = Boolean(value);
        else campo.value = value === null || value === undefined ? '' : value;

        campo.dispatchEvent(new Event('input', { bubbles: true }));
        campo.dispatchEvent(new Event('change', { bubbles: true }));
    });
}

function setupDatosInforme() {
    const modoLluvia = document.getElementById('modoPrecipitacion');
    const panelLluvia = document.getElementById('panelLluviaMensual');
    const actualizarPanelLluvia = () => {
        panelLluvia.classList.toggle('hidden', modoLluvia.value !== 'mensual');
    };

    modoLluvia.addEventListener('change', actualizarPanelLluvia);
    actualizarPanelLluvia();
}

async function eliminarCaso(id, event) {
    event.stopPropagation();
    if (!confirm("¿Desea eliminar este caso guardado?")) return;

    try {
        const response = await fetch(`/api/cases/${encodeURIComponent(id)}`, { method: 'DELETE' });
        if (response.status === 401) {
            mostrarPantallaAcceso('La sesión venció. Inicia sesión de nuevo.');
            return;
        }
        if (!response.ok) {
            throw new Error(`No se pudo eliminar el caso (${response.status}).`);
        }

        if (casoActualId === id) {
            casoActualId = null;
            casoActualCanManage = true;
            setCaseReadOnly(false);
            actualizarTextoGuardarCaso();
        }
        await cargarCasosServidor();
    } catch (error) {
        console.error('No se pudo eliminar el caso.', error);
        alert(error.message);
    }
}

function renderizarListaCasos() {
    const container = document.getElementById('listaCasosContainer');

    if (casosGuardados.length === 0) {
        container.replaceChildren();
        const empty = document.createElement('div');
        empty.className = 'rounded-xl border border-slate-200 bg-slate-50 p-3 text-center text-xs text-slate-500';
        empty.textContent = 'No hay fincas propias ni compartidas todavía.';
        container.appendChild(empty);
        return;
    }

    container.replaceChildren();
    casosGuardados.forEach(c => {
        const item = document.createElement('div');
        item.className = 'rounded-xl border border-slate-200 bg-white p-3 transition-all hover:border-emerald-500 group shadow-sm';
        const top = document.createElement('div');
        top.className = 'flex items-center justify-between gap-3';
        const openButton = document.createElement('button');
        openButton.type = 'button';
        openButton.className = 'flex min-w-0 flex-1 items-center gap-3 text-left';
        openButton.addEventListener('click', () => cargarCaso(c.id));
        const details = document.createElement('span');
        details.className = 'min-w-0';
        const name = document.createElement('h4');
        name.className = 'truncate text-xs font-bold text-slate-800 group-hover:text-emerald-700';
        name.textContent = c.nombre;
        const date = document.createElement('span');
        date.className = 'block text-[10px] text-slate-500';
        date.textContent = c.access === 'shared'
            ? `Compartida por ${c.owner} · ${c.fecha}`
            : `${c.access === 'admin' ? `Propietario: ${c.owner} · ` : 'Propia · '}${c.fecha}`;
        details.append(name, date);
        const access = document.createElement('span');
        access.className = c.access === 'shared'
            ? 'rounded-full bg-sky-100 px-2 py-1 text-[9px] font-bold text-sky-900'
            : 'rounded-full bg-emerald-100 px-2 py-1 text-[9px] font-bold text-emerald-900';
        access.textContent = c.access === 'shared' ? 'Solo lectura' : c.access === 'admin' ? 'Admin' : 'Propia';
        openButton.append(details, access);
        top.appendChild(openButton);

        if (c.canManage) {
            const deleteButton = document.createElement('button');
            deleteButton.type = 'button';
            deleteButton.className = 'rounded-lg p-2 text-slate-500 hover:bg-rose-50 hover:text-rose-700';
            deleteButton.title = 'Eliminar finca';
            deleteButton.setAttribute('aria-label', `Eliminar finca ${c.nombre}`);
            deleteButton.innerHTML = '<i data-lucide="trash-2" class="h-4 w-4"></i>';
            deleteButton.addEventListener('click', event => eliminarCaso(c.id, event));
            top.appendChild(deleteButton);
        }
        item.appendChild(top);

        if (c.canManage) {
            const shareForm = document.createElement('form');
            shareForm.className = 'mt-3 flex flex-wrap items-center gap-2 border-t border-slate-100 pt-3';
            shareForm.addEventListener('submit', event => compartirCaso(event, c.id));
            const recipient = document.createElement('select');
            recipient.name = 'userId';
            recipient.required = true;
            recipient.setAttribute('aria-label', `Seleccionar usuario para compartir ${c.nombre}`);
            recipient.className = 'min-w-0 flex-1 rounded-lg border border-slate-300 px-2 py-2 text-xs';
            const placeholder = document.createElement('option');
            placeholder.value = '';
            placeholder.textContent = usuariosDisponibles.length ? 'Elegir usuario…' : 'No hay usuarios activos';
            recipient.appendChild(placeholder);
            usuariosDisponibles
                .filter(account => account.role === 'user' && account.isActive && account.id !== c.ownerId)
                .forEach(account => {
                    const option = document.createElement('option');
                    option.value = account.id;
                    option.textContent = account.username;
                    recipient.appendChild(option);
                });
            const shareButton = document.createElement('button');
            shareButton.type = 'submit';
            shareButton.disabled = recipient.options.length < 2;
            shareButton.className = 'rounded-lg bg-emerald-800 px-3 py-2 text-xs font-bold text-white disabled:cursor-not-allowed disabled:opacity-50';
            shareButton.textContent = 'Compartir';
            shareForm.append(recipient, shareButton);
            item.appendChild(shareForm);

            if (c.sharedWith?.length) {
                const sharedList = document.createElement('div');
                sharedList.className = 'mt-2 flex flex-wrap gap-2';
                c.sharedWith.forEach(account => {
                    const shareBadge = document.createElement('span');
                    shareBadge.className = 'inline-flex items-center gap-1 rounded-full bg-sky-50 px-2 py-1 text-[10px] font-medium text-sky-900';
                    shareBadge.textContent = `Compartida con ${account.username}`;
                    const revokeButton = document.createElement('button');
                    revokeButton.type = 'button';
                    revokeButton.className = 'rounded-full p-0.5 text-sky-800 hover:bg-sky-200';
                    revokeButton.setAttribute('aria-label', `Revocar acceso de ${account.username} a ${c.nombre}`);
                    revokeButton.textContent = '×';
                    revokeButton.addEventListener('click', event => revocarComparticion(event, c.id, account.userId));
                    shareBadge.appendChild(revokeButton);
                    sharedList.appendChild(shareBadge);
                });
                item.appendChild(sharedList);
            }
        }

        container.appendChild(item);
    });
    lucide.createIcons();
}

async function compartirCaso(event, caseId) {
    event.preventDefault();
    const form = event.currentTarget;
    const userId = new FormData(form).get('userId');
    if (!userId) return;
    try {
        const response = await fetch(`/api/cases/${encodeURIComponent(caseId)}/shares`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ userId })
        });
        if (!response.ok) throw new Error(`No se pudo compartir la finca (${response.status}).`);
        await cargarCasosServidor();
    } catch (error) {
        alert(error.message);
    }
}

async function revocarComparticion(event, caseId, userId) {
    event.preventDefault();
    event.stopPropagation();
    try {
        const response = await fetch(`/api/cases/${encodeURIComponent(caseId)}/shares/${encodeURIComponent(userId)}`, {
            method: 'DELETE'
        });
        if (!response.ok) throw new Error(`No se pudo revocar el acceso (${response.status}).`);
        await cargarCasosServidor();
    } catch (error) {
        alert(error.message);
    }
}

async function cargarUsuariosServidor() {
    const response = await fetch('/api/users');
    if (!response.ok) throw new Error(`No se pudieron cargar los usuarios (${response.status}).`);
    const users = await response.json();
    usuariosDisponibles = users;
    renderizarUsuarios(users);
    renderizarListaCasos();
}

async function cargarShareRecipientsServidor() {
    const response = await fetch('/api/share-recipients');
    if (!response.ok) throw new Error(`No se pudieron cargar las cuentas disponibles (${response.status}).`);
    usuariosDisponibles = await response.json();
    renderizarListaCasos();
}

function renderizarUsuarios(users) {
    const container = document.getElementById('listaUsuarios');
    container.replaceChildren();
    users.forEach(user => {
        const card = document.createElement('article');
        card.className = 'rounded-xl border border-slate-200 bg-white p-4';
        const heading = document.createElement('div');
        heading.className = 'flex flex-wrap items-center justify-between gap-2';
        const identity = document.createElement('div');
        const name = document.createElement('h3');
        name.className = 'text-sm font-bold text-slate-900';
        name.textContent = user.username;
        const meta = document.createElement('p');
        meta.className = 'text-xs text-slate-500';
        meta.textContent = `${user.role === 'admin' ? 'Administrador' : 'Usuario'} · ${user.isActive ? 'Activo' : 'Suspendido'}`;
        identity.append(name, meta);
        heading.appendChild(identity);

        if (user.role === 'user') {
            const statusButton = document.createElement('button');
            statusButton.type = 'button';
            statusButton.className = user.isActive
                ? 'rounded-lg border border-rose-200 px-3 py-2 text-xs font-semibold text-rose-800 hover:bg-rose-50'
                : 'rounded-lg border border-emerald-200 px-3 py-2 text-xs font-semibold text-emerald-800 hover:bg-emerald-50';
            statusButton.textContent = user.isActive ? 'Suspender' : 'Reactivar';
            statusButton.addEventListener('click', async () => {
                try {
                    const response = await fetch(`/api/users/${encodeURIComponent(user.id)}/status`, {
                        method: 'PUT',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({ isActive: !user.isActive })
                    });
                    if (!response.ok) throw new Error(`No se pudo actualizar la cuenta (${response.status}).`);
                    await cargarUsuariosServidor();
                } catch (error) {
                    document.getElementById('usuariosMensaje').textContent = error.message;
                }
            });
            heading.appendChild(statusButton);

            const passwordForm = document.createElement('form');
            passwordForm.className = 'mt-3 flex flex-wrap gap-2';
            passwordForm.addEventListener('submit', async event => {
                event.preventDefault();
                const password = new FormData(passwordForm).get('password');
                try {
                    const response = await fetch(`/api/users/${encodeURIComponent(user.id)}/password`, {
                        method: 'PUT',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({ password })
                    });
                    if (!response.ok) throw new Error(`No se pudo cambiar la contraseña (${response.status}).`);
                    passwordForm.reset();
                    document.getElementById('usuariosMensaje').textContent = `Contraseña actualizada para ${user.username}.`;
                } catch (error) {
                    document.getElementById('usuariosMensaje').textContent = error.message;
                }
            });
            const passwordInput = document.createElement('input');
            passwordInput.name = 'password';
            passwordInput.type = 'password';
            passwordInput.minLength = 8;
            passwordInput.required = true;
            passwordInput.autocomplete = 'new-password';
            passwordInput.placeholder = 'Nueva contraseña (mín. 8 caracteres)';
            passwordInput.setAttribute('aria-label', `Nueva contraseña para ${user.username}`);
            passwordInput.className = 'min-w-0 flex-1 rounded-lg border border-slate-300 px-3 py-2 text-xs';
            const passwordButton = document.createElement('button');
            passwordButton.type = 'submit';
            passwordButton.className = 'rounded-lg bg-slate-800 px-3 py-2 text-xs font-bold text-white hover:bg-slate-900';
            passwordButton.textContent = 'Cambiar contraseña';
            passwordForm.append(passwordInput, passwordButton);
            card.append(heading, passwordForm);
        } else {
            card.appendChild(heading);
        }
        container.appendChild(card);
    });
    if (users.length === 0) {
        const empty = document.createElement('p');
        empty.className = 'rounded-xl border border-slate-200 bg-slate-50 p-4 text-sm text-slate-500';
        empty.textContent = 'No hay usuarios registrados.';
        container.appendChild(empty);
    }
}

function setupTabs() {
    const tablist = document.querySelector('[role="tablist"]');
    const tabs = Array.from(tablist.querySelectorAll('[role="tab"]'));
    const panels = tabs.map(tab => document.getElementById(tab.getAttribute('aria-controls')));

    function activarPestana(tab, moverFoco = false) {
        tabs.forEach((currentTab, index) => {
            const activa = currentTab === tab;
            currentTab.setAttribute('aria-selected', String(activa));
            currentTab.tabIndex = activa ? 0 : -1;
            currentTab.classList.toggle('bg-emerald-700', activa);
            currentTab.classList.toggle('text-white', activa);
            currentTab.classList.toggle('shadow-md', activa);
            currentTab.classList.toggle('bg-white/70', !activa);
            currentTab.classList.toggle('text-slate-600', !activa);
            currentTab.classList.toggle('hover:bg-white', !activa);
            currentTab.classList.toggle('hover:text-emerald-800', !activa);
            panels[index].hidden = !activa;
        });

        if (moverFoco) tab.focus();
    }

    tabs.forEach(tab => {
        tab.addEventListener('click', () => activarPestana(tab));
    });

    tablist.addEventListener('keydown', event => {
        const selectedTab = event.target.closest('[role="tab"]');
        const visibleTabs = tabs.filter(tab => !tab.hidden);
        const selectedIndex = visibleTabs.indexOf(selectedTab);
        if (selectedIndex < 0) return;

        let nextIndex;
        switch (event.key) {
            case 'ArrowRight':
                nextIndex = (selectedIndex + 1) % visibleTabs.length;
                break;
            case 'ArrowLeft':
                nextIndex = (selectedIndex - 1 + visibleTabs.length) % visibleTabs.length;
                break;
            case 'Home':
                nextIndex = 0;
                break;
            case 'End':
                nextIndex = visibleTabs.length - 1;
                break;
            default:
                return;
        }

        event.preventDefault();
        activarPestana(visibleTabs[nextIndex], true);
    });
}

function setupIlustracionFinca() {
    const campos = [
        'material', 'areaTecho', 'areaEfectivaCaptacion', 'capacidadTanque', 'tipoCultivo', 'sistemaRiego',
        'variedadCultivo', 'nivelInicialTanquePct', 'reservaTanqueL',
        'checkAnimales', 'tipoGanado', 'cabezasBovinos', 'checkCultivo', 'areaCultivo',
        'checkAzolla', 'areaAzolla', 'checkModoTecnico', 'formaReservorio',
        'largoFondo', 'anchoFondo'
    ];

    campos.forEach(id => {
        const campo = document.getElementById(id);
        campo.addEventListener('input', actualizarIlustracionFinca);
        campo.addEventListener('change', actualizarIlustracionFinca);
    });
    actualizarIlustracionFinca();
}

function actualizarIlustracionFinca() {
    const material = document.getElementById('material');
    const areaTecho = parseFloat(document.getElementById('areaTecho').value) || 0;
    const areaEfectivaInput = document.getElementById('areaEfectivaCaptacion').value;
    const areaEfectivaValor = areaEfectivaInput === '' ? areaTecho : Number(areaEfectivaInput);
    const areaEfectiva = Number.isFinite(areaEfectivaValor) ? areaEfectivaValor : areaTecho;
    const capacidadTanque = document.getElementById('capacidadTanque');
    const cultivo = document.getElementById('tipoCultivo');
    const sistemaRiego = document.getElementById('sistemaRiego');
    const activoCultivo = document.getElementById('checkCultivo').checked;
    const activoAnimales = document.getElementById('checkAnimales').checked;
    const activoAzolla = document.getElementById('checkAzolla').checked;
    const modoTecnico = document.getElementById('checkModoTecnico').checked;
    const formaReservorio = document.getElementById('formaReservorio').value;

    const materialLabel = material.options[material.selectedIndex].textContent.trim();
    const variedadCultivo = document.getElementById('variedadCultivo').value.trim();
    const cultivoBaseLabel = cultivo.options[cultivo.selectedIndex].textContent.trim();
    const cultivoLabel = variedadCultivo ? `${cultivoBaseLabel} · ${variedadCultivo}` : cultivoBaseLabel;
    const riegoLabel = sistemaRiego.options[sistemaRiego.selectedIndex].textContent.trim();
    const capacidadTecnica = modoTecnico
        ? Calculator.calcularVolumenUtilTecnico({
            forma: formaReservorio,
            largoFondo: Number(document.getElementById('largoFondo').value) || 0,
            anchoFondo: Number(document.getElementById('anchoFondo').value) || 0,
            profundidadTotal: Number(document.getElementById('profundidadTotal').value) || 0,
            bordeLibre: Number(document.getElementById('bordeLibre').value) || 0,
            zonaMuerta: Number(document.getElementById('zonaMuerta').value) || 0,
            taludHV: Number(document.getElementById('taludHV').value) || 1.5
        }).volumenUtilM3
        : null;
    const capacidadLabel = modoTecnico
        ? `${capacidadTecnica.toLocaleString('es-CR')} m³ útiles`
        : (capacidadTanque.value ? `${capacidadTanque.value} m³` : 'Sin definir');
    const formatArea = area => `${area.toLocaleString('es-CR')} m²`;
    const areaCultivo = parseFloat(document.getElementById('areaCultivo').value) || 0;
    const areaAzolla = parseFloat(document.getElementById('areaAzolla').value) || 0;
    const tipoGanado = document.getElementById('tipoGanado');
    const tipoGanadoLabel = tipoGanado.options[tipoGanado.selectedIndex].textContent.trim();
    const cantidadAnimales = parseFloat(document.getElementById('cabezasBovinos').value) || 0;
    const gruposCultivo = {
        maiz: document.getElementById('mapaCultivoMaiz'),
        melon: document.getElementById('mapaCultivoMelon'),
        pasto: document.getElementById('mapaCultivoPasto'),
        hortalizas: document.getElementById('mapaCultivoHortalizas')
    };
    const ganadoLabel = activoAnimales
        ? `${cantidadAnimales.toLocaleString('es-CR')} ${cantidadAnimales === 1 ? 'animal' : 'animales'} · ${tipoGanadoLabel}`
        : 'No activado';
    const materialPatterns = {
        '0.90': 'url(#materialZinc)',
        '0.85': 'url(#materialPlastico)',
        '0.92': 'url(#materialGeomembrana)'
    };
    const rectangular = modoTecnico && formaReservorio !== 'circular';
    const medidasReservorio = modoTecnico
        ? ` · fondo ${document.getElementById('largoFondo').value || 0} × ${document.getElementById('anchoFondo').value || 0} m`
        : '';

    document.getElementById('mapaTecho').setAttribute('fill', materialPatterns[material.value] || 'url(#materialZinc)');
    document.getElementById('mapaAreaTecho').textContent = `Techo: ${formatArea(areaTecho)}`;
    document.getElementById('mapaAreaEfectiva').textContent =
        areaEfectivaInput === '' ? 'Área efectiva: igual al área de techo' : `Área efectiva: ${formatArea(areaEfectiva)}`;
    document.getElementById('mapaCapacidad').textContent = `${capacidadLabel}${medidasReservorio}`;
    document.getElementById('mapaNivelTanque').textContent =
        `Inicio: ${document.getElementById('nivelInicialTanquePct').value || 100}% · Reserva: ${Number(document.getElementById('reservaTanqueL').value || 0).toLocaleString('es-CR')} L`;
    document.getElementById('mapaTanqueTitulo').textContent = modoTecnico ? 'Reservorio' : 'Tanque de almacenamiento';
    document.getElementById('mapaTanqueCircular').style.display = rectangular ? 'none' : '';
    document.getElementById('mapaTanqueRectangular').style.display = rectangular ? '' : 'none';
    document.getElementById('mapaParcela').style.display = activoCultivo ? '' : 'none';
    document.getElementById('mapaSinCultivo').style.display = activoCultivo ? 'none' : '';
    document.getElementById('mapaCultivoTitulo').textContent = cultivoLabel;
    document.getElementById('mapaAreaCultivo').textContent = `Área: ${formatArea(areaCultivo)}`;
    document.getElementById('mapaRiego').textContent = activoCultivo ? `Riego: ${riegoLabel}` : '';
    Object.entries(gruposCultivo).forEach(([valor, grupo]) => {
        grupo.style.display = activoCultivo && valor === cultivo.value ? '' : 'none';
    });
    document.getElementById('mapaGanado').style.display = activoAnimales ? '' : 'none';
    document.getElementById('mapaSinGanado').style.display = activoAnimales ? 'none' : '';
    document.getElementById('mapaGanadoTitulo').textContent = tipoGanadoLabel;
    document.getElementById('mapaGanadoDetalle').textContent =
        `${cantidadAnimales.toLocaleString('es-CR')} ${cantidadAnimales === 1 ? 'animal' : 'animales'}`;
    document.getElementById('mapaAzolla').style.display = activoAzolla ? '' : 'none';
    document.getElementById('mapaAreaAzolla').textContent = `Azolla: ${formatArea(areaAzolla)}`;
    document.getElementById('ilustracionMaterial').textContent = materialLabel;
    document.getElementById('ilustracionCapacidad').textContent = capacidadLabel;
    document.getElementById('ilustracionAreaTecho').textContent =
        `${formatArea(areaTecho)} · efectiva ${formatArea(areaEfectiva)}`;
    document.getElementById('ilustracionCultivo').textContent = activoCultivo
        ? `${cultivoLabel} · ${formatArea(areaCultivo)}`
        : 'No activado';
    document.getElementById('ilustracionRiego').textContent = riegoLabel;
    document.getElementById('ilustracionGanado').textContent = ganadoLabel;
    document.getElementById('mapaFincaDescripcion').textContent =
        `Esquema cenital ilustrativo. Techo de ${formatArea(areaTecho)} con área efectiva ${formatArea(areaEfectiva)} y cubierta de ${materialLabel}; ` +
        `${modoTecnico ? 'reservorio' : 'tanque'} de ${capacidadLabel}, inicio ${document.getElementById('nivelInicialTanquePct').value || 100}% y reserva ${Number(document.getElementById('reservaTanqueL').value || 0).toLocaleString('es-CR')} L; ` +
        `${document.getElementById('mapaLluvia').textContent}; ` +
        `${activoCultivo ? `${cultivoLabel}, ${formatArea(areaCultivo)}, riego ${riegoLabel}` : 'sin cultivo activado'}; ` +
        `${activoAnimales ? ganadoLabel : 'sin ganado'}${activoAzolla ? `; Azolla ${formatArea(areaAzolla)}` : ''}. ` +
        'El contorno y las posiciones no representan dimensiones reales.';
}

function setupToggles() {
    const checkAnimales = document.getElementById('checkAnimales');
    const seccionAnimales = document.getElementById('seccionAnimales');
    const lblAnimales = document.getElementById('lblAnimales');

    checkAnimales.addEventListener('change', () => {
        const activo = checkAnimales.checked;
        seccionAnimales.classList.toggle('hidden', !activo);
        lblAnimales.textContent = activo ? "Sí" : "No";
        lblAnimales.className = `ml-2 text-xs font-bold ${activo ? 'text-teal-800' : 'text-slate-400'}`;
    });

    const checkCultivo = document.getElementById('checkCultivo');
    const seccionCultivo = document.getElementById('seccionCultivo');
    const lblCultivo = document.getElementById('lblCultivo');

    checkCultivo.addEventListener('change', () => {
        const activo = checkCultivo.checked;
        seccionCultivo.classList.toggle('hidden', !activo);
        lblCultivo.textContent = activo ? "Sí" : "No";
        lblCultivo.className = `ml-2 text-xs font-bold ${activo ? 'text-teal-800' : 'text-slate-400'}`;
    });

    const checkAzolla = document.getElementById('checkAzolla');
    const seccionAzolla = document.getElementById('seccionAzolla');

    checkAzolla.addEventListener('change', () => {
        seccionAzolla.classList.toggle('hidden', !checkAzolla.checked);
    });
}

function setupModoTecnico() {
    const checkTecnico = document.getElementById('checkModoTecnico');
    const panelGeo = document.getElementById('panelGeometriaTecnica');
    const panelCap = document.getElementById('panelCaptacionTecnica');

    const inputsTecnicos = ['formaReservorio', 'largoFondo', 'anchoFondo', 'profundidadTotal', 'bordeLibre', 'zonaMuerta', 'taludHV', 'intensidadIDF', 'primerLavado'];

    checkTecnico.addEventListener('change', () => {
        const activo = checkTecnico.checked;
        panelGeo.classList.toggle('hidden', !activo);
        panelCap.classList.toggle('hidden', !activo);
        if (activo) recalcularGeometriaEnPantalla();
    });

    inputsTecnicos.forEach(id => {
        const el = document.getElementById(id);
        if (el) el.addEventListener('input', () => {
            if (document.getElementById('checkModoTecnico').checked) {
                recalcularGeometriaEnPantalla();
            }
        });
    });
}

function recalcularGeometriaEnPantalla() {
    const geo = {
        forma: document.getElementById('formaReservorio').value,
        largoFondo: parseFloat(document.getElementById('largoFondo').value) || 0,
        anchoFondo: parseFloat(document.getElementById('anchoFondo').value) || 0,
        profundidadTotal: parseFloat(document.getElementById('profundidadTotal').value) || 0,
        bordeLibre: parseFloat(document.getElementById('bordeLibre').value) || 0,
        zonaMuerta: parseFloat(document.getElementById('zonaMuerta').value) || 0,
        taludHV: parseFloat(document.getElementById('taludHV').value) || 1.5
    };

    const resGeo = Calculator.calcularVolumenUtilTecnico(geo);

    document.getElementById('lblVolumenUtilM3').textContent = `${resGeo.volumenUtilM3.toLocaleString()} m³`;
    document.getElementById('lblDetalleVolumen').textContent = `Útil = almacenamiento - zona muerta = ${resGeo.volumenUtilLitros.toLocaleString()} L. Profundidad útil efectiva: ${resGeo.hUtil} m.`;
}

function ejecutarCalculo() {
    const modoTecnico = document.getElementById('checkModoTecnico').checked;
    const leerNumero = id => {
        const valor = document.getElementById(id).value.trim();
        return valor === '' ? null : Number(valor);
    };
    const mostrarError = mensaje => {
        const error = document.getElementById('errorCalculo');
        error.textContent = mensaje;
        error.classList.remove('hidden');
        return false;
    };
    const errorCalculo = document.getElementById('errorCalculo');
    errorCalculo.textContent = '';
    errorCalculo.classList.add('hidden');

    const idsLluvia = ['lluviaEne', 'lluviaFeb', 'lluviaMar', 'lluviaAbr', 'lluviaMay', 'lluviaJun',
        'lluviaJul', 'lluviaAgo', 'lluviaSep', 'lluviaOct', 'lluviaNov', 'lluviaDic'];
    const precipitacionMensual = idsLluvia.map(leerNumero);
    const idsEventos = ['eventosLluviaEne', 'eventosLluviaFeb', 'eventosLluviaMar', 'eventosLluviaAbr',
        'eventosLluviaMay', 'eventosLluviaJun', 'eventosLluviaJul', 'eventosLluviaAgo', 'eventosLluviaSep',
        'eventosLluviaOct', 'eventosLluviaNov', 'eventosLluviaDic'];
    const eventosLluviaMensuales = idsEventos.map(id => leerNumero(id) ?? NaN);
    const modoPrecipitacion = document.getElementById('modoPrecipitacion').value;

    if (modoPrecipitacion === 'mensual'
        && precipitacionMensual.some(mm => mm === null || !Number.isFinite(mm) || mm < 0)) {
        return mostrarError('Para usar lluvia directa, ingrese los 12 acumulados mensuales en mm/mes. No se aceptan valores negativos ni meses faltantes.');
    }

    const areaTecho = leerNumero('areaTecho') ?? 0;
    const areaEfectivaCaptacion = leerNumero('areaEfectivaCaptacion');
    const coeficienteSuperficie = leerNumero('coeficienteSuperficie');
    const eficienciaCaptacionPct = leerNumero('eficienciaCaptacionPct') ?? 100;
    const nivelInicialTanquePct = leerNumero('nivelInicialTanquePct') ?? 100;
    const reservaTanqueL = leerNumero('reservaTanqueL') ?? 0;
    const capacidadTanqueM3 = leerNumero('capacidadTanque') ?? 0;
    const intensidadIDF = leerNumero('intensidadIDF') ?? 100;
    const primerLavado = leerNumero('primerLavado') ?? 0;
    const etoMmDia = leerNumero('etoReferenciaMmDia');
    const kcPersonalizado = leerNumero('kcPersonalizado');
    const kcbCultivo = leerNumero('kcbCultivo');
    const keCultivo = leerNumero('keCultivo');
    const eficienciaRiegoPct = leerNumero('eficienciaRiegoPct');
    const activoCultivo = document.getElementById('checkCultivo').checked;
    const activoAzolla = document.getElementById('checkAzolla').checked;

    if (!Number.isFinite(areaTecho) || areaTecho < 0) return mostrarError('El área del techo debe ser un número igual o mayor que cero.');
    if (areaEfectivaCaptacion !== null && (!Number.isFinite(areaEfectivaCaptacion) || areaEfectivaCaptacion < 0)) {
        return mostrarError('El área efectiva de captación debe ser igual o mayor que cero.');
    }
    if (areaEfectivaCaptacion !== null && areaEfectivaCaptacion > areaTecho) {
        return mostrarError('El área efectiva no puede superar el área total de techo ingresada.');
    }
    if (coeficienteSuperficie !== null && (!Number.isFinite(coeficienteSuperficie) || coeficienteSuperficie < 0 || coeficienteSuperficie > 1)) {
        return mostrarError('El coeficiente de superficie debe estar entre 0 y 1.');
    }
    if (eficienciaCaptacionPct < 0 || eficienciaCaptacionPct > 100) {
        return mostrarError('La eficiencia de recolección debe estar entre 0 y 100%.');
    }
    if (nivelInicialTanquePct < 0 || nivelInicialTanquePct > 100) {
        return mostrarError('El nivel inicial del tanque debe estar entre 0 y 100%.');
    }
    if (capacidadTanqueM3 < 0 || reservaTanqueL < 0) {
        return mostrarError('La capacidad y la reserva del tanque no pueden ser negativas.');
    }
    if (intensidadIDF < 0 || primerLavado < 0) {
        return mostrarError('La intensidad IDF y el primer lavado deben ser valores iguales o mayores que cero.');
    }
    if (eventosLluviaMensuales.some(eventos => Number.isFinite(eventos) && eventos < 0)) {
        return mostrarError('La cantidad de eventos de lluvia por mes no puede ser negativa.');
    }
    if (eventosLluviaMensuales.some(eventos => Number.isFinite(eventos) && !Number.isInteger(eventos))) {
        return mostrarError('La cantidad de eventos de lluvia por mes debe ser un número entero.');
    }
    const cantidadAnimales = leerNumero('cabezasBovinos') ?? 0;
    const areaCultivo = leerNumero('areaCultivo') ?? 0;
    if (cantidadAnimales < 0 || areaCultivo < 0) {
        return mostrarError('La cantidad de animales y el área de cultivo deben ser iguales o mayores que cero.');
    }
    if (etoMmDia !== null && (!Number.isFinite(etoMmDia) || etoMmDia < 0)) {
        return mostrarError('La ETo debe ser igual o mayor que cero.');
    }
    if (eficienciaRiegoPct !== null && (!Number.isFinite(eficienciaRiegoPct) || eficienciaRiegoPct <= 0 || eficienciaRiegoPct > 100)) {
        return mostrarError('La eficiencia alternativa de riego debe ser mayor que 0 y hasta 100%.');
    }
    if (kcPersonalizado !== null && (!Number.isFinite(kcPersonalizado) || kcPersonalizado < 0)) {
        return mostrarError('El Kc directo debe ser igual o mayor que cero.');
    }
    if ((kcbCultivo === null) !== (keCultivo === null) && kcPersonalizado === null) {
        return mostrarError('Ingrese Kcb y Ke juntos, o deje ambos vacíos. También puede usar un Kc directo.');
    }
    if (activoCultivo && (etoMmDia === 0 || kcPersonalizado === 0
        || (kcPersonalizado === null && kcbCultivo !== null && kcbCultivo + keCultivo === 0))) {
        return mostrarError('Para calcular la demanda del cultivo, ETo y el coeficiente seleccionado deben ser mayores que cero.');
    }
    if (kcbCultivo !== null && (!Number.isFinite(kcbCultivo) || kcbCultivo < 0)
        || keCultivo !== null && (!Number.isFinite(keCultivo) || keCultivo < 0)) {
        return mostrarError('Kcb y Ke deben ser valores iguales o mayores que cero.');
    }

    const geometria = {
        forma: document.getElementById('formaReservorio').value,
        largoFondo: leerNumero('largoFondo') ?? 0,
        anchoFondo: leerNumero('anchoFondo') ?? 0,
        profundidadTotal: leerNumero('profundidadTotal') ?? 0,
        bordeLibre: leerNumero('bordeLibre') ?? 0,
        zonaMuerta: leerNumero('zonaMuerta') ?? 0,
        taludHV: leerNumero('taludHV') ?? 1.5
    };
    if ([geometria.largoFondo, geometria.anchoFondo, geometria.profundidadTotal, geometria.bordeLibre,
        geometria.zonaMuerta, geometria.taludHV].some(valor => valor < 0)) {
        return mostrarError('Las dimensiones del reservorio no pueden ser negativas.');
    }
    if (modoTecnico && (geometria.profundidadTotal <= geometria.bordeLibre + geometria.zonaMuerta
        || geometria.largoFondo <= 0
        || (geometria.forma !== 'circular' && geometria.anchoFondo <= 0)
        || (geometria.forma === 'rect_talud' && geometria.taludHV <= 0))) {
        return mostrarError('Revise la geometría: se requiere profundidad útil y dimensiones de fondo mayores que cero.');
    }
    const capacidadCalculadaL = modoTecnico
        ? Calculator.calcularVolumenUtilTecnico(geometria).volumenUtilLitros
        : capacidadTanqueM3 * 1000;
    if (!Number.isFinite(capacidadCalculadaL) || capacidadCalculadaL <= 0) {
        return mostrarError('La capacidad útil del tanque debe ser mayor que cero. Revise las dimensiones y la geometría.');
    }
    if (reservaTanqueL > capacidadCalculadaL
        || reservaTanqueL > capacidadCalculadaL * nivelInicialTanquePct / 100) {
        return mostrarError('La reserva no puede superar la capacidad útil ni el volumen disponible al inicio.');
    }

    const lecturaOpcionalNoNegativa = [
        ['dotacionGrupoAnimalLdia', 'La bebida medida del grupo'],
        ['aguaLimpieza', 'El agua de limpieza'],
        ['aguaEnfriamientoLdia', 'El agua de enfriamiento'],
        ['aguaProcesoAnimalLdia', 'El agua de proceso animal'],
        ['perdidaTanqueLdia', 'Las pérdidas del tanque'],
        ['reposicionAzollaLdia', 'La reposición de Azolla'],
        ['areaAzolla', 'El área de Azolla'],
        ['laminaAzolla', 'La lámina de Azolla'],
        ['evaporacionAzolla', 'La evaporación de Azolla'],
        ['infiltracionAzolla', 'La infiltración de Azolla'],
        ['capacidadCanaletaLs', 'La capacidad de la canaleta'],
        ['capacidadFiltroLs', 'La capacidad del filtro'],
        ['capacidadReboseLs', 'La capacidad del rebose']
    ];
    for (const [id, label] of lecturaOpcionalNoNegativa) {
        const value = leerNumero(id);
        if (value !== null && (!Number.isFinite(value) || value < 0)) {
            return mostrarError(`${label} debe ser igual o mayor que cero.`);
        }
    }
    const fraccionAzolla = leerNumero('fraccionAzolla') ?? 1;
    if (fraccionAzolla < 0 || fraccionAzolla > 1) {
        return mostrarError('La fracción inicial de Azolla debe estar entre 0 y 1.');
    }

    const params = {
        modoTecnico: modoTecnico,
        canton: document.getElementById('canton').value,
        distrito: document.getElementById('distrito').value,
        escenarioClima: document.getElementById('escenarioClima').value,
        modoPrecipitacion: modoPrecipitacion,
        precipitacionMensual: precipitacionMensual,
        areaTecho: areaTecho,
        areaCaptacionEfectiva: areaEfectivaCaptacion,
        materialCoef: parseFloat(document.getElementById('material').value) || 0.9,
        coeficienteSuperficie: coeficienteSuperficie,
        eficienciaCaptacion: eficienciaCaptacionPct / 100,
        capacidadTanque: capacidadTanqueM3,

        intensidadIDF: intensidadIDF,
        primerLavado: primerLavado,
        eventosLluviaMensuales: eventosLluviaMensuales,
        nivelInicialTanquePct: nivelInicialTanquePct,
        reservaTanqueL: reservaTanqueL,
        perdidaTanqueLdia: leerNumero('perdidaTanqueLdia') ?? 0,

        geometria: geometria,

        activoAnimales: document.getElementById('checkAnimales').checked,
        tipoGanado: document.getElementById('tipoGanado').value,
        cabezasBovinos: cantidadAnimales,
        aguaLimpieza: parseFloat(document.getElementById('aguaLimpieza').value) || 0,
        dotacionGrupoAnimalLdia: leerNumero('dotacionGrupoAnimalLdia'),
        aguaEnfriamientoLdia: leerNumero('aguaEnfriamientoLdia') ?? 0,
        aguaProcesoAnimalLdia: leerNumero('aguaProcesoAnimalLdia') ?? 0,

        activoCultivo: activoCultivo,
        tipoCultivo: document.getElementById('tipoCultivo').value,
        etapaFenologica: document.getElementById('etapaFenologica').value,
        areaCultivo: areaCultivo,
        sistemaRiego: parseFloat(document.getElementById('sistemaRiego').value) || 0.85,
        eficienciaRiego: eficienciaRiegoPct === null
            ? (parseFloat(document.getElementById('sistemaRiego').value) || 0.85)
            : eficienciaRiegoPct / 100,
        etoMmDia: etoMmDia,
        kcPersonalizado: kcPersonalizado,
        kcbCultivo: kcbCultivo,
        keCultivo: keCultivo,

        azolla: {
            activo: activoAzolla,
            area: leerNumero('areaAzolla') ?? 0,
            lamina: leerNumero('laminaAzolla') ?? 0,
            fraccionInicio: fraccionAzolla,
            evaporacion: leerNumero('evaporacionAzolla'),
            infiltracion: leerNumero('infiltracionAzolla'),
            reposicionLdia: leerNumero('reposicionAzollaLdia') ?? 0
        },

        rangoAnios: parseInt(document.getElementById('rangoAnios').value) || 1
    };

    const res = Calculator.calcular(params);

    document.getElementById('resCaptacion').textContent = res.captacionAnual.toLocaleString() + " L";
    document.getElementById('resPrecipitacionAnual').textContent = `${res.precipitacionAnualMm.toLocaleString('es-CR')} mm`;
    document.getElementById('resCaudalPico').textContent = `${res.caudalPicoLs} L/s`;
    document.getElementById('resDemandaDiaria').textContent = res.demandaDiariaTotal.toLocaleString() + " L/día";
    document.getElementById('resConfiabilidad').textContent = res.confiabilidad + "%";
    document.getElementById('resAguaDerramada').textContent = res.aguaDerramadaTotal.toLocaleString() + " L";

    document.getElementById('lblCaudalPico').textContent = res.caudalPicoLs + " L/s";

    document.getElementById('detGanado').textContent = res.demandaGanado.toLocaleString() + " L/día";
    document.getElementById('detCultivo').textContent = res.demandaCultivo.toLocaleString() + " L/día";
    document.getElementById('detAzolla').textContent = res.demandaAzolla.toLocaleString() + " L/día";
    document.getElementById('detAreaMax').textContent = res.areaMaxCultivoM2.toLocaleString() + " m²";
    document.getElementById('detTanque').textContent = res.capacidadTanqueL.toLocaleString() + " Litros";
    document.getElementById('mapaLluvia').textContent =
        `Lluvia anual: ${res.precipitacionAnualMm.toLocaleString('es-CR')} mm · IDF: ${res.caudalPicoLs} L/s`;
    actualizarIlustracionFinca();
    renderizarResumenDatos(params, res);

    const alertBox = document.getElementById('alertBox');
    const alertMessage = document.getElementById('alertMessage');

    if (res.confiabilidad < 70) {
        alertBox.className = "p-3.5 rounded-2xl border bg-rose-50/95 border-rose-300 text-rose-900 shadow-md backdrop-blur-md flex items-center gap-3";
        alertMessage.textContent = "Alerta crítica: La confiabilidad del sistema es baja (" + res.confiabilidad + "%). Riego o bebida en riesgo durante la racha seca.";
    } else if (res.confiabilidad < 90) {
        alertBox.className = "p-3.5 rounded-2xl border bg-amber-50/95 border-amber-300 text-amber-900 shadow-md backdrop-blur-md flex items-center gap-3";
        alertMessage.textContent = "Precaución: Confiabilidad del " + res.confiabilidad + "%. Se sugiere aumentar la captación o el tamaño del reservorio.";
    } else {
        alertBox.className = "p-3.5 rounded-2xl border bg-emerald-50/95 border-emerald-300 text-emerald-900 shadow-md backdrop-blur-md flex items-center gap-3";
        alertMessage.textContent = "Excelente balance: Confiabilidad del " + res.confiabilidad + "% para la finca.";
    }

    const tituloGrafico = document.getElementById('tituloGrafico');
    const nombresEscenario = {
        tipico: 'Año típico',
        seco: 'Año seco',
        humedo: 'Año húmedo'
    };
    const nombreEscenario = params.modoPrecipitacion === 'mensual'
        ? 'Serie mensual directa'
        : (nombresEscenario[params.escenarioClima] || 'Escenario seleccionado');
    tituloGrafico.innerHTML = `<i data-lucide="line-chart" class="text-emerald-700"></i> Agua mes a mes · ${res.anios} ${res.anios === 1 ? 'año' : 'años'} · ${nombreEscenario}`;
    lucide.createIcons();

    renderGraficoMultilinea(res);
    return true;
}

function renderizarResumenDatos(params, res) {
    const lista = document.getElementById('listaDatosCaso');
    lista.textContent = '';
    const agregar = texto => {
        const item = document.createElement('li');
        item.textContent = texto;
        lista.appendChild(item);
    };

    const fuenteLluvia = params.modoPrecipitacion === 'mensual'
        ? 'serie mensual directa ingresada; se omiten los factores de escenario y distrito'
        : 'perfil mensual estimado de la aplicación con escenario y factor distrital; no es una medición local verificada';
    agregar(`Precipitación: ${res.precipitacionAnualMm.toLocaleString('es-CR')} mm/año (${fuenteLluvia}). No confundir con la intensidad IDF.`);
    if (params.modoPrecipitacion === 'mensual') {
        const meses = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Set', 'Oct', 'Nov', 'Dic'];
        const serie = params.precipitacionMensual
            .map((mm, index) => `${meses[index]} ${Number(mm).toLocaleString('es-CR')} mm`)
            .join('; ');
        agregar(`Acumulados mensuales usados: ${serie}.`);
    }
    agregar(`Caudal pico: ${res.caudalPicoLs} L/s, calculado desde IDF (${params.intensidadIDF} mm/h), área efectiva (${res.areaCaptacionEfectiva} m²), coeficiente ${res.coeficienteSuperficie} y eficiencia de recolección ${(res.eficienciaCaptacion * 100).toLocaleString('es-CR')}%.`);
    agregar(`Captación anual estimada desde el techo: ${res.captacionAnual.toLocaleString('es-CR')} L; primer lavado ${res.primerLavadoAplicado ? `descontado (${res.perdidaPrimerLavadoL.toLocaleString('es-CR')} L/año)` : 'no descontado'}.`);
    if (res.primerLavadoSinEventos) {
        agregar('Primer lavado no se descontó: se requieren los conteos de eventos de lluvia de los 12 meses para no inventar una distribución.');
    } else if (params.primerLavado > 0 && !params.modoTecnico) {
        agregar('El dato de primer lavado se conserva, pero no se aplica porque el modo técnico está desactivado.');
    }

    agregar(`Tanque: inicio ${(res.nivelInicialTanquePct).toLocaleString('es-CR')}% (${res.nivelInicialTanqueL.toLocaleString('es-CR')} L); reserva indisponible ${res.reservaTanqueL.toLocaleString('es-CR')} L; pérdidas ${res.perdidaTanqueLdia.toLocaleString('es-CR')} L/día.`);
    if (params.modoTecnico) {
        agregar(`Geometría técnica registrada: ${params.geometria.forma}, fondo ${params.geometria.largoFondo} × ${params.geometria.anchoFondo} m, profundidad ${params.geometria.profundidadTotal} m, borde libre ${params.geometria.bordeLibre} m y zona muerta ${params.geometria.zonaMuerta} m.`);
    }
    if (params.activoCultivo) {
        const cultivo = document.getElementById('tipoCultivo');
        const cultivoNombre = cultivo.options[cultivo.selectedIndex]?.textContent.trim() || params.tipoCultivo;
        const variedad = document.getElementById('variedadCultivo').value.trim();
        agregar(`Cultivo ${cultivoNombre}${variedad ? ` · ${variedad}` : ''}: ${params.areaCultivo.toLocaleString('es-CR')} m²; demanda calculada con ETo ${res.etoMmDia.toLocaleString('es-CR')} mm/día, coeficiente ${res.kcCultivo.toLocaleString('es-CR')} (${res.fuenteKc}) y eficiencia ${(res.eficienciaRiego * 100).toLocaleString('es-CR')}%; resultado ${res.demandaCultivo.toLocaleString('es-CR')} L/día.`);
        if (params.etoMmDia === null) agregar('ETo vacía: se conserva el supuesto actual de la aplicación, 5 mm/día; no es un dato local verificado.');
    }
    if (params.activoAnimales) {
        const tipoGanado = document.getElementById('tipoGanado');
        const tipoGanadoNombre = tipoGanado.options[tipoGanado.selectedIndex]?.textContent.trim() || params.tipoGanado;
        agregar(`Animales: ${params.cabezasBovinos.toLocaleString('es-CR')} unidades de ${tipoGanadoNombre}; bebida ${params.dotacionGrupoAnimalLdia === null ? 'estimada mediante la dotación predeterminada' : `ingresada para el grupo (${params.dotacionGrupoAnimalLdia.toLocaleString('es-CR')} L/día)`}; limpieza, enfriamiento y proceso suman a la demanda.`);
    }
    if (params.azolla.activo) {
        agregar(`Azolla: ${params.azolla.area.toLocaleString('es-CR')} m², lámina ${params.azolla.lamina.toLocaleString('es-CR')} m, nivel inicial ${(params.azolla.fraccionInicio * 100).toLocaleString('es-CR')}%; evaporación ${params.azolla.evaporacion ?? 'sin dato'} y infiltración ${params.azolla.infiltracion ?? 'sin dato'} mm/día; reposición ${params.azolla.reposicionLdia.toLocaleString('es-CR')} L/día; demanda promedio neta ${res.demandaAzolla.toLocaleString('es-CR')} L/día.`);
        agregar('La demanda de Azolla compensa lluvia y pérdidas por mes, sin simular almacenamiento propio ni rebose; no se usa un Kc universal.');
        if (res.azollaDatosIncompletos) agregar('Azolla: falta evaporación o infiltración; el balance no inventa esos valores y puede subestimar su demanda.');
    }
    agregar('La disponibilidad se aproxima con pasos mensuales; no representa secuencias de lluvia, operación diaria ni una simulación hidráulica del sistema.');

    const capacidadPico = Number(res.caudalPicoLs);
    [
        ['capacidadCanaletaLs', 'canaleta'],
        ['capacidadFiltroLs', 'filtro'],
        ['capacidadReboseLs', 'rebose']
    ].forEach(([id, nombre]) => {
        const capacidad = document.getElementById(id).value.trim();
        if (capacidad !== '') {
            const relacion = Number(capacidad) < capacidadPico ? 'menor que' : 'igual o mayor que';
            agregar(`Capacidad registrada de ${nombre}: ${Number(capacidad).toLocaleString('es-CR')} L/s, ${relacion} el caudal pico ${res.caudalPicoLs} L/s; es una comparación indicativa, no una certificación hidráulica.`);
        }
    });

    const camposUsados = new Set([
        'checkModoTecnico', 'modoPrecipitacion', 'lluviaEne', 'lluviaFeb', 'lluviaMar', 'lluviaAbr',
        'lluviaMay', 'lluviaJun', 'lluviaJul', 'lluviaAgo', 'lluviaSep', 'lluviaOct', 'lluviaNov',
        'lluviaDic', 'areaEfectivaCaptacion', 'coeficienteSuperficie', 'eficienciaCaptacionPct',
        'nivelInicialTanquePct', 'perdidaTanqueLdia', 'reservaTanqueL', 'intensidadIDF', 'primerLavado',
        'capacidadCanaletaLs', 'capacidadFiltroLs', 'capacidadReboseLs', 'eventosLluviaEne', 'eventosLluviaFeb',
        'eventosLluviaMar', 'eventosLluviaAbr', 'eventosLluviaMay', 'eventosLluviaJun', 'eventosLluviaJul',
        'eventosLluviaAgo', 'eventosLluviaSep', 'eventosLluviaOct', 'eventosLluviaNov', 'eventosLluviaDic',
        'formaReservorio', 'largoFondo', 'anchoFondo', 'profundidadTotal', 'bordeLibre', 'zonaMuerta', 'taludHV',
        'dotacionGrupoAnimalLdia', 'aguaEnfriamientoLdia', 'aguaProcesoAnimalLdia', 'etoReferenciaMmDia',
        'kcPersonalizado', 'kcbCultivo', 'keCultivo', 'eficienciaRiegoPct', 'areaAzolla', 'laminaAzolla',
        'fraccionAzolla', 'evaporacionAzolla', 'infiltracionAzolla', 'reposicionAzollaLdia'
    ]);

    document.querySelectorAll('[data-case-field]').forEach(campo => {
        if (camposUsados.has(campo.id) || campo.type === 'checkbox') return;
        const valor = campo.value.trim();
        if (!valor || (campo.type === 'number' && Number(valor) === 0)) return;
        const etiqueta = Array.from(document.querySelectorAll('label[for]'))
            .find(label => label.htmlFor === campo.id)?.textContent.trim() || campo.id;
        agregar(`${etiqueta}: ${valor}. Registrado para contexto/trazabilidad; no se usa en el balance.`);
    });
}

function renderGraficoMultilinea(res) {
    const ctx = document.getElementById('chartBalance').getContext('2d');

    if (chartInstance) {
        chartInstance.destroy();
    }

    chartInstance = new Chart(ctx, {
        type: 'line',
        data: {
            labels: res.labels,
            datasets: [
                {
                    label: 'En el tanque al cierre',
                    data: res.nivelTanqueSerie,
                    borderColor: '#10b981',
                    backgroundColor: 'rgba(16, 185, 129, 0.1)',
                    borderWidth: 3,
                    fill: true,
                    tension: 0.3,
                    pointBackgroundColor: '#10b981',
                    pointStyle: 'circle',
                    pointRadius: 4
                },
                {
                    label: 'Recogida durante el mes',
                    data: res.captacionLluviaSerie,
                    borderColor: '#0284c7',
                    borderWidth: 2,
                    borderDash: [5, 5],
                    fill: false,
                    tension: 0.2,
                    pointBackgroundColor: '#0284c7',
                    pointStyle: 'rect',
                    pointRadius: 3
                },
                {
                    label: 'Usada durante el mes',
                    data: res.consumoFincaSerie,
                    borderColor: '#f43f5e',
                    borderWidth: 2,
                    borderDash: [2, 3],
                    fill: false,
                    tension: 0.2,
                    pointBackgroundColor: '#f43f5e',
                    pointStyle: 'triangle',
                    pointRadius: 3
                }
            ]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            plugins: {
                legend: {
                    display: true,
                    position: 'bottom',
                    labels: {
                        usePointStyle: true,
                        boxWidth: 12,
                        padding: 16,
                        font: { size: 12, weight: 'bold' }
                    }
                },
                tooltip: {
                    callbacks: {
                        title: items => items.length ? `Mes: ${items[0].label}` : '',
                        label: context => `${context.dataset.label}: ${Number(context.parsed.y).toLocaleString('es-CR')} L`
                    }
                }
            },
            scales: {
                y: {
                    beginAtZero: true,
                    grid: { color: 'rgba(226, 232, 240, 0.8)' },
                    title: {
                        display: true,
                        text: 'Agua (litros)',
                        font: { size: 12, weight: 'bold' }
                    },
                    ticks: {
                        callback: value => Number(value).toLocaleString('es-CR')
                    }
                },
                x: {
                    grid: { display: false },
                    title: {
                        display: true,
                        text: 'Mes',
                        font: { size: 12, weight: 'bold' }
                    },
                    ticks: {
                        maxTicksLimit: 12,
                        maxRotation: 0,
                        minRotation: 0
                    }
                }
            }
        }
    });
}

async function generarInformePDF() {
    if (!window.jspdf) {
        alert("El módulo de PDF aún se está cargando, reintenta en un momento...");
        return;
    }

    const { jsPDF } = window.jspdf;
    const doc = new jsPDF('p', 'mm', 'a4');

    const nombreFinca = document.getElementById('nombreFinca')?.value || "Finca";
    const selectCanton = document.getElementById('canton');
    const selectDistrito = document.getElementById('distrito');

    const cantonText = selectCanton.options[selectCanton.selectedIndex]?.text || "N/A";
    const distritoText = selectDistrito.options[selectDistrito.selectedIndex]?.text || "N/A";

    doc.setFillColor(6, 95, 70);
    doc.rect(0, 0, 210, 25, 'F');
    doc.setTextColor(255, 255, 255);
    doc.setFontSize(15);
    doc.setFont("helvetica", "bold");
    doc.text("REPORTE TÉCNICO DE BALANCE HÍDRICO (IMN / FAO)", 14, 16);

    doc.setTextColor(40, 40, 40);
    doc.setFontSize(10);
    doc.setFont("helvetica", "normal");
    doc.text(`Fecha de emisión: ${new Date().toLocaleDateString('es-CR')}`, 14, 33);
    doc.text(`Finca: ${nombreFinca}`, 14, 39);
    doc.text(`Ubicación: Cantón de ${cantonText}, Distrito de ${distritoText}`, 14, 45);

    doc.setFillColor(240, 253, 244);
    doc.roundedRect(14, 52, 182, 22, 3, 3, 'F');
    doc.setTextColor(6, 95, 70);
    doc.setFontSize(10);
    doc.setFont("helvetica", "bold");
    doc.text("CAPTACIÓN ANUAL ESTIMADA:", 18, 60);
    doc.setFontSize(13);
    doc.text(document.getElementById('resCaptacion')?.innerText || "0 L", 18, 68);

    doc.setFontSize(10);
    doc.text("CONFIABILIDAD DEL SISTEMA:", 110, 60);
    doc.setFontSize(13);
    doc.text(document.getElementById('resConfiabilidad')?.innerText || "0%", 110, 68);

    doc.setTextColor(30, 41, 59);
    doc.setFontSize(11);
    doc.setFont("helvetica", "bold");
    doc.text("Detalle del Balance e Indicadores", 14, 83);

    doc.setFontSize(9);
    doc.setFont("helvetica", "normal");
    doc.text(`• Bebida Animal + Limpieza: ${document.getElementById('detGanado')?.innerText || '0 L/día'}`, 18, 91);
    doc.text(`• Riego de Cultivo (Ajuste FAO-56): ${document.getElementById('detCultivo')?.innerText || '0 L/día'}`, 18, 97);
    doc.text(`• Demanda Estanque Azolla: ${document.getElementById('detAzolla')?.innerText || '0 L/día'}`, 18, 103);
    doc.text(`• Área Máxima de Cultivo Abastecible: ${document.getElementById('detAreaMax')?.innerText || '0 m²'}`, 18, 109);
    doc.text(`• Capacidad Total del Tanque: ${document.getElementById('detTanque')?.innerText || '0 Litros'}`, 18, 115);
    doc.text(`• Lluvia anual: ${document.getElementById('resPrecipitacionAnual')?.innerText || '0 mm'} · Caudal pico IDF: ${document.getElementById('resCaudalPico')?.innerText || '0 L/s'}`, 18, 121);

    const canvas = document.getElementById("chartBalance");
    if (canvas) {
        const img = canvas.toDataURL("image/png");
        doc.setFontSize(11);
        doc.setFont("helvetica", "bold");
        doc.text("Proyección del Tanque (Balance Mensual)", 14, 132);
        doc.addImage(img, "PNG", 14, 136, 182, 85);
    }

    const resumenDatos = Array.from(document.querySelectorAll('#listaDatosCaso li'))
        .map(item => item.textContent.trim())
        .filter(Boolean);
    if (resumenDatos.length > 0) {
        doc.addPage();
        let posicionY = 20;
        const escribirTituloDatos = () => {
            doc.setTextColor(30, 41, 59);
            doc.setFontSize(12);
            doc.setFont("helvetica", "bold");
            doc.text("DATOS INCORPORADOS, TRAZABILIDAD Y LIMITACIONES", 14, posicionY);
            posicionY += 10;
            doc.setFontSize(9);
            doc.setFont("helvetica", "normal");
        };
        escribirTituloDatos();

        resumenDatos.forEach(item => {
            const lineas = doc.splitTextToSize(`• ${item}`, 178);
            const alto = lineas.length * 4.5;
            if (posicionY + alto > 275) {
                doc.addPage();
                posicionY = 20;
                escribirTituloDatos();
            }
            doc.text(lineas, 16, posicionY);
            posicionY += alto + 2;
        });
    }

    doc.setFontSize(8);
    doc.setTextColor(120, 120, 120);
    doc.text("Generado por Cosecha de Agua Guanacaste - Universidad Nacional de Costa Rica (CEMEDE)", 14, 285);

    doc.save(`Informe_Agua_${nombreFinca}_${cantonText}.pdf`);
}