const Calculator = {
    tasasGanado: {
        bovino_leche: 110,
        bovino_carne: 50,
        bovino_toro: 70,
        porcino_engorde: 8,
        equino: 45,
        ovino_caprino: 10,
        avicola_100: 30
    },

    distritosPorCanton: {
        hojancha: ["Hojancha", "Monte Romo", "Puerto Carrillo", "Huacas", "Matambú"],
        nicoya: ["Nicoya", "Mansión", "San Antonio", "Quebrada Honda", "Sámara", "Nosara", "Belén de Nosarita"],
        liberia: ["Liberia", "Cañas Dulces", "Mayorga", "Nacascolo", "Curubandé"],
        santa_cruz: ["Santa Cruz", "Bolsón", "Veintisiete de Abril", "Tempate", "Cartagena", "Cuajiniquil", "Diriá", "Cabo Velas", "Tamarindo"],
        bagaces: ["Bagaces", "La Fortuna", "Mogote", "Río Naranjo"],
        carrillo: ["Filadelfia", "Palmira", "Sardinal", "Belén"],
        canas: ["Cañas", "Palmira", "San Miguel", "Bebedero", "Porozal"],
        abangares: ["Las Juntas", "Sierra", "San Juan", "Colorado"],
        tilaran: ["Tilarán", "Quebrada Grande", "Tronadora", "Santa Rosa", "Líbano", "Tierras Morenas", "Arenal"],
        nandayure: ["Carmona", "Santa Rita", "Zapotal", "San Pablo", "Porvenir", "Bejuco"],
        la_cruz: ["La Cruz", "Santa Cecilia", "La Garita", "Santa Elena"]
    },

    // Factores de corrección climática específicos por distrito basados en estaciones IMN y Zonas de Vida (Holdridge)
   factoresDistritosIMN: {
    // Hojancha
    "hojancha": 1.05, "monte_romo": 1.15, "puerto_carrillo": 0.90, "huacas": 0.95, "matambu": 1.00,
    // Nicoya
    "nicoya": 1.00, "mansion": 1.05, "san_antonio": 0.95, "quebrada_honda": 0.90, "samara": 0.92, "nosara": 1.20, "belen_de_nosarita": 1.05,
    // Liberia
    "liberia": 1.00, "canas_dulces": 1.25, "mayorga": 1.10, "nacascolo": 0.85, "curubande": 1.15,
    // Santa Cruz
    "santa_cruz": 1.00, "bolson": 0.95, "veintisiete_de_abril": 0.92, "tempate": 0.90, "cartagena": 0.95, "cuajiniquil": 0.88, "diria": 1.05, "cabo_velas": 0.85, "tamarindo": 0.85,
    // Bagaces
    "bagaces": 1.00, "la_fortuna": 1.30, "mogote": 0.95, "rio_naranjo": 1.40,
    // Carrillo
    "filadelfia": 1.00, "palmira": 0.98, "sardinal": 0.92, "belen": 0.95,
    // Cañas
    "canas": 1.00, "san_miguel": 1.05, "bebedero": 0.90, "porozal": 0.92,
    // Abangares
    "las_juntas": 1.10, "sierra": 1.15, "san_juan": 1.05, "colorado": 0.95,
    // Tilarán
    "tilaran": 1.35, "quebrada_grande": 1.40, "tronadora": 1.30, "santa_rosa": 1.25, "libano": 1.20, "tierras_morenas": 1.45, "arenal": 1.50,
    // Nandayure
    "carmona": 1.05, "santa_rita": 1.00, "zapotal": 1.15, "san_pablo": 1.05, "porvenir": 1.00, "bejuco": 0.95,
    // La Cruz
    "la_cruz": 0.95, "santa_cecilia": 1.25, "la_garita": 1.00, "santa_elena": 1.10
},

    precipitacionBase: [10, 15, 25, 70, 220, 260, 180, 210, 320, 340, 140, 30],
    diasPorMes: [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31],
    nombresMeses: ["Ene", "Feb", "Mar", "Abr", "May", "Jun", "Jul", "Ago", "Set", "Oct", "Nov", "Dic"],

    calcularVolumenUtilTecnico: function(p) {
        const hUtil = Math.max(0, p.profundidadTotal - p.bordeLibre - p.zonaMuerta);
        let volM3 = 0;

        if (p.forma === 'rect_vert') {
            volM3 = p.largoFondo * p.anchoFondo * hUtil;
        } else if (p.forma === 'rect_talud') {
            const largoMedio = p.largoFondo + (p.taludHV * hUtil);
            const anchoMedio = p.anchoFondo + (p.taludHV * hUtil);
            volM3 = largoMedio * anchoMedio * hUtil;
        } else {
            const r = p.largoFondo / 2;
            volM3 = Math.PI * Math.pow(r, 2) * hUtil;
        }

        return {
            volumenUtilM3: parseFloat(volM3.toFixed(2)),
            volumenUtilLitros: Math.round(volM3 * 1000),
            hUtil: hUtil.toFixed(2)
        };
    },

    normalizarNombreDistrito: function(nombre) {
        return nombre.toLowerCase()
            .normalize("NFD").replace(/[\u0300-\u036f]/g, "")
            .replace(/\s+/g, '_');
    },

    puntoEnAnillo: function(punto, anillo) {
        const [x, y] = punto;
        let dentro = false;

        for (let i = 0, j = anillo.length - 1; i < anillo.length; j = i++) {
            const [x1, y1] = anillo[i];
            const [x2, y2] = anillo[j];
            const dx = x2 - x1;
            const dy = y2 - y1;
            const productoCruzado = (x - x1) * dy - (y - y1) * dx;
            const productoPunto = (x - x1) * dx + (y - y1) * dy;
            const longitudCuadrada = dx * dx + dy * dy;

            if (longitudCuadrada > 0
                && Math.abs(productoCruzado) <= 1e-10
                && productoPunto >= -1e-10
                && productoPunto <= longitudCuadrada + 1e-10) {
                return true;
            }

            if ((y1 > y) !== (y2 > y) && x < (dx * (y - y1)) / dy + x1) {
                dentro = !dentro;
            }
        }

        return dentro;
    },

    puntoEnPoligono: function(punto, poligono) {
        if (!poligono.length || !this.puntoEnAnillo(punto, poligono[0])) {
            return false;
        }

        return !poligono.slice(1).some(anillo => this.puntoEnAnillo(punto, anillo));
    },

    puntoEnGeometria: function(punto, geometria) {
        if (geometria.type === 'Polygon') {
            return this.puntoEnPoligono(punto, geometria.coordinates);
        }

        if (geometria.type === 'MultiPolygon') {
            return geometria.coordinates.some(poligono => this.puntoEnPoligono(punto, poligono));
        }

        return false;
    },

    encontrarUbicacionGPS: function(lat, lon, limites) {
        if (!Number.isFinite(lat) || !Number.isFinite(lon) || lat < -90 || lat > 90 || lon < -180 || lon > 180) {
            return null;
        }

        const punto = [lon, lat];
        const cantonesEncontrados = Object.entries(limites.cantones)
            .filter(([, geometria]) => this.puntoEnGeometria(punto, geometria));

        if (cantonesEncontrados.length !== 1) {
            return null;
        }

        const [canton] = cantonesEncontrados[0];
        const distritosPermitidos = new Set((this.distritosPorCanton[canton] || [])
            .map(nombre => this.normalizarNombreDistrito(nombre)));
        const equivalenciasFuente = {
            fortuna: 'la_fortuna',
            juntas: 'las_juntas'
        };
        const distritosEncontrados = limites.districts.filter(distrito =>
            distritosPermitidos.has(equivalenciasFuente[distrito.key] || distrito.key)
            && this.puntoEnGeometria(punto, distrito.geometry));

        return {
            canton,
            distrito: distritosEncontrados.length === 1
                ? (equivalenciasFuente[distritosEncontrados[0].key] || distritosEncontrados[0].key)
                : null
        };
    },

    calcular: function(params) {
        let factorClima = 1.0;
        if (params.escenarioClima === 'seco') factorClima = 0.75;
        if (params.escenarioClima === 'humedo') factorClima = 1.20;

        const factorDistrito = params.distrito
            ? (this.factoresDistritosIMN[params.distrito] ?? 1.0)
            : 1.0;

        const usaLluviaDirecta = params.modoPrecipitacion === 'mensual';
        const perfilLluvia = usaLluviaDirecta
            ? params.precipitacionMensual.map(mm => Number(mm))
            : this.precipitacionBase.map(mm => mm * factorClima * factorDistrito);
        const areaTecho = params.areaCaptacionEfectiva ?? params.areaTecho;
        const coeficienteSuperficie = params.coeficienteSuperficie ?? params.materialCoef;
        const eficienciaCaptacion = params.eficienciaCaptacion ?? 1;
        const eficienciaRiego = params.eficienciaRiego ?? params.sistemaRiego ?? 0.85;

        let capacidadTanqueL = params.capacidadTanque * 1000;
        if (params.modoTecnico && params.geometria) {
            const tec = this.calcularVolumenUtilTecnico(params.geometria);
            capacidadTanqueL = tec.volumenUtilLitros;
        }

        const intensidad = params.intensidadIDF ?? 100;
        const caudalPicoLs = (intensidad * areaTecho * coeficienteSuperficie * eficienciaCaptacion) / 3600;

        let demandaGanado = 0;
        if (params.activoAnimales) {
            const consumoPorAnimal = this.tasasGanado[params.tipoGanado] || 50;
            const bebidaGrupo = params.dotacionGrupoAnimalLdia ?? params.cabezasBovinos * consumoPorAnimal;
            demandaGanado = bebidaGrupo
                + (params.aguaLimpieza || 0)
                + (params.aguaEnfriamientoLdia || 0)
                + (params.aguaProcesoAnimalLdia || 0);
        }

        let demandaCultivo = 0;
        const kcEtapas = { inicial: 0.40, desarrollo: 0.80, media: 1.15, final: 0.60 };
        let kcCultivo = params.kcPersonalizado ?? null;
        let fuenteKc = 'Kc predeterminado de etapa (supuesto de la aplicación)';
        if (kcCultivo !== null) {
            fuenteKc = 'Kc ingresado';
        } else if (params.kcbCultivo !== null && params.kcbCultivo !== undefined
            && params.keCultivo !== null && params.keCultivo !== undefined) {
            kcCultivo = params.kcbCultivo + params.keCultivo;
            fuenteKc = 'Kcb + Ke ingresados';
        } else {
            kcCultivo = kcEtapas[params.etapaFenologica] || 1.0;
        }
        const etoMmDia = params.etoMmDia ?? 5;
        if (params.activoCultivo) {
            demandaCultivo = (params.areaCultivo * etoMmDia * kcCultivo) / eficienciaRiego;
        }

        const azolla = params.azolla || {};
        const activoAzolla = params.activoAzolla ?? azolla.activo ?? false;
        const areaAzolla = azolla.area ?? params.areaAzolla ?? 0;
        const laminaAzolla = azolla.lamina ?? params.laminaAzolla ?? 0;
        const fraccionAzolla = azolla.fraccionInicio ?? params.fraccionAzolla ?? 1;
        const evaporacionAzolla = azolla.evaporacion ?? null;
        const infiltracionAzolla = azolla.infiltracion ?? null;
        const reposicionAzollaLdia = azolla.reposicionLdia || 0;
        const perdidaTanqueLdia = params.perdidaTanqueLdia || 0;
        const reservaTanqueL = Math.min(capacidadTanqueL, params.reservaTanqueL || 0);
        const nivelInicialTanquePct = params.nivelInicialTanquePct ?? 100;
        const nivelInicialTanqueL = Math.min(
            capacidadTanqueL,
            Math.max(reservaTanqueL, capacidadTanqueL * nivelInicialTanquePct / 100)
        );

        const eventosLluvia = params.eventosLluviaMensuales || [];
        const primerLavado = params.modoTecnico ? (params.primerLavado || 0) : 0;
        const eventosCompletos = eventosLluvia.length === 12
            && eventosLluvia.every(eventos => Number.isFinite(Number(eventos)) && Number(eventos) >= 0);
        const primerLavadoAplicado = primerLavado > 0 && eventosCompletos;
        const perdidasPrimerLavadoMm = perfilLluvia.map((mm, index) =>
            primerLavadoAplicado
                ? Math.min(mm, primerLavado * Number(eventosLluvia[index]))
                : 0
        );
        const lluviaCaptableMm = perfilLluvia.map((mm, index) => Math.max(0, mm - perdidasPrimerLavadoMm[index]));
        const precipitacionAnualMm = perfilLluvia.reduce((total, mm) => total + mm, 0);
        const precipitacionCaptableAnualMm = lluviaCaptableMm.reduce((total, mm) => total + mm, 0);
        const perdidasPrimerLavadoL = areaTecho * perdidasPrimerLavadoMm.reduce((total, mm) => total + mm, 0)
            * coeficienteSuperficie * eficienciaCaptacion;
        const captacionAnual = areaTecho * precipitacionCaptableAnualMm
            * coeficienteSuperficie * eficienciaCaptacion;

        const intensidadLluviaAzolla = activoAzolla
            ? (evaporacionAzolla || 0) + (infiltracionAzolla || 0)
            : 0;
        const llenadoInicialAzollaL = activoAzolla
            ? areaAzolla * laminaAzolla * 1000 * Math.max(0, 1 - fraccionAzolla)
            : 0;
        const demandaAzollaMensual = perfilLluvia.map((mm, index) => {
            if (!activoAzolla) return 0;
            const perdidaDiaria = intensidadLluviaAzolla * areaAzolla;
            const lluviaDirectaL = areaAzolla * mm;
            const demandaNeta = Math.max(0, perdidaDiaria * this.diasPorMes[index] - lluviaDirectaL);
            return demandaNeta
                + reposicionAzollaLdia * this.diasPorMes[index]
                + (index === 0 ? llenadoInicialAzollaL : 0);
        });
        const demandaAzollaAnual = demandaAzollaMensual.reduce((total, litros) => total + litros, 0);
        const demandaAzollaPromedio = demandaAzollaAnual / 365;
        const demandaDiariaBase = demandaGanado + demandaCultivo + perdidaTanqueLdia;
        const demandaDiariaTotal = demandaDiariaBase + demandaAzollaPromedio;

        const anios = params.rangoAnios || 1;
        const totalMeses = anios * 12;

        const labels = [];
        const nivelTanqueSerie = [];
        const captacionLluviaSerie = [];
        const consumoFincaSerie = [];

        let nivelTanque = nivelInicialTanqueL;
        let aguaDerramadaTotal = 0;
        let diasConAgua = 0;
        let totalDiasTotal = 0;
        let captacionSimuladaTotal = 0;

        for (let m = 0; m < totalMeses; m++) {
            const mesIdx = m % 12;
            const mesNombre = this.nombresMeses[mesIdx];
            const numAnio = Math.floor(m / 12) + 1;

            const label = anios === 1 ? mesNombre : `${mesNombre} A${numAnio}`;
            labels.push(label);

            const dias = this.diasPorMes[mesIdx];
            totalDiasTotal += dias;

            const captacionMes = areaTecho * lluviaCaptableMm[mesIdx]
                * coeficienteSuperficie * eficienciaCaptacion;
            const consumoMes = demandaDiariaBase * dias + demandaAzollaMensual[mesIdx];
            captacionSimuladaTotal += captacionMes;

            let nuevoNivel = nivelTanque + captacionMes - consumoMes;

            if (nuevoNivel > capacidadTanqueL) {
                aguaDerramadaTotal += (nuevoNivel - capacidadTanqueL);
                nuevoNivel = capacidadTanqueL;
            }

            if (nuevoNivel < reservaTanqueL) {
                nuevoNivel = reservaTanqueL;
            } else {
                diasConAgua += dias;
            }

            nivelTanque = nuevoNivel;

            nivelTanqueSerie.push(Math.round(nivelTanque));
            captacionLluviaSerie.push(Math.round(captacionMes));
            consumoFincaSerie.push(Math.round(consumoMes));
        }

        const confiabilidad = Math.min(100, Math.round((diasConAgua / totalDiasTotal) * 100));
        const aguaDisponibleDiariaRiego = Math.max(0, (captacionAnual / 365) - demandaGanado - demandaAzollaPromedio - perdidaTanqueLdia);
        const demandaPorMetroCuadrado = etoMmDia * kcCultivo;
        const areaMaxCultivoM2 = demandaPorMetroCuadrado > 0
            ? Math.round((aguaDisponibleDiariaRiego * eficienciaRiego) / demandaPorMetroCuadrado)
            : 0;

        return {
            demandaGanado: Math.round(demandaGanado),
            demandaCultivo: Math.round(demandaCultivo),
            demandaAzolla: Math.round(demandaAzollaPromedio),
            demandaDiariaTotal: Math.round(demandaDiariaTotal),
            captacionAnual: Math.round(captacionAnual),
            precipitacionAnualMm: Math.round(precipitacionAnualMm * 10) / 10,
            precipitacionCaptableAnualMm: Math.round(precipitacionCaptableAnualMm * 10) / 10,
            perdidaPrimerLavadoL: Math.round(perdidasPrimerLavadoL),
            primerLavadoAplicado: primerLavadoAplicado,
            primerLavadoSinEventos: params.modoTecnico && primerLavado > 0 && !eventosCompletos,
            capacidadTanqueL: capacidadTanqueL,
            nivelInicialTanqueL: Math.round(nivelInicialTanqueL),
            nivelInicialTanquePct: nivelInicialTanquePct,
            reservaTanqueL: Math.round(reservaTanqueL),
            caudalPicoLs: caudalPicoLs.toFixed(2),
            aguaDerramadaTotal: Math.round(aguaDerramadaTotal),
            confiabilidad: confiabilidad,
            areaMaxCultivoM2: Math.max(0, areaMaxCultivoM2),
            areaCaptacionEfectiva: areaTecho,
            coeficienteSuperficie: coeficienteSuperficie,
            eficienciaCaptacion: eficienciaCaptacion,
            perdidaTanqueLdia: perdidaTanqueLdia,
            etoMmDia: etoMmDia,
            kcCultivo: kcCultivo,
            fuenteKc: fuenteKc,
            eficienciaRiego: eficienciaRiego,
            demandaSimuladaL: Math.round(captacionSimuladaTotal),
            azollaDatosIncompletos: activoAzolla && (evaporacionAzolla === null || infiltracionAzolla === null),
            labels: labels,
            nivelTanqueSerie: nivelTanqueSerie,
            captacionLluviaSerie: captacionLluviaSerie,
            consumoFincaSerie: consumoFincaSerie,
            anios: anios
        };
    }
};