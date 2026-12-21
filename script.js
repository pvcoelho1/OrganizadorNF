"use strict";

// ======================================================
// ORGANIZADOR NF - CONFIGURACOES
// ======================================================

const API_ORACLE = "/api/relacionamentos";
const API_ROMANEIO = "/api/romaneio";
const API_PLATINUM = "/api/romaneios-platinum";

const INTERVALO_PLATINUM = 60000;

const arquivosProduto = [];
const arquivosCaixa = [];

let relacionamentosOracle = [];
let notasOrganizadas = [];
let pendenciasFaturamento = [];
let pendenciasDocumentais = [];

let registrosRomaneio = [];
let romaneioAtual = "";
let modoRomaneio = false;

let romaneiosPlatinum = [];
let carregandoPlatinum = false;
let atualizacaoPlatinum = null;

let consultando = false;
let processando = false;
let inicializado = false;

// ======================================================
// ELEMENTOS
// ======================================================

const ids = [
    "inputProduto",
    "inputCaixa",
    "statusProduto",
    "statusCaixa",
    "statusOracle",
    "btnConsultarOracle",
    "btnOrganizar",
    "btnLimpar",
    "btnGerarPDF",
    "btnAtualizarPendencias",
    "btnSelecionarTodas",
    "btnExportarPendencias",
    "btnEmailFaturamento",
    "totalPDFs",
    "totalOrganizadas",
    "totalPendencias",
    "totalPedidos",
    "corpoTabela",
    "corpoPendencias",
    "mensagemStatus",
    "numeroRomaneio",
    "btnConsultarRomaneio",
    "btnOrganizarRomaneio",
    "btnLimparRomaneio",
    "statusRomaneio",
    "totalNotasRomaneio",
    "totalPDFsRomaneio",
    "totalPendentesRomaneio",
    "corpoRomaneio",
    "corpoPlatinum"
];

const elementos = Object.fromEntries(
    ids.map(id => [id, document.getElementById(id)])
);

function el(id) {
    return elementos[id] || document.getElementById(id);
}

function texto(id, valor) {
    const elemento = el(id);
    if (elemento) elemento.textContent = String(valor);
}

function evento(id, tipo, funcao) {
    const elemento = el(id);

    if (!elemento) {
        console.warn("Controle não encontrado:", id);
        return;
    }

    elemento.addEventListener(tipo, funcao);
}

function criarCelula(linha, valor) {
    const td = document.createElement("td");
    td.textContent = String(valor ?? "");
    linha.appendChild(td);
    return td;
}

function mensagemTabela(id, mensagem, colunas) {
    const corpo = el(id);
    if (!corpo) return;

    corpo.replaceChildren();

    const tr = document.createElement("tr");
    const td = criarCelula(tr, mensagem);

    td.colSpan = colunas;
    td.className = "tabela-vazia";

    corpo.appendChild(tr);
}

// ======================================================
// CONFIGURAR PDF
// ======================================================

function configurarPDF() {
    if (!window.pdfjsLib || !window.PDFLib) {
        throw new Error(
            "Bibliotecas PDF.js ou pdf-lib não carregadas."
        );
    }

    pdfjsLib.GlobalWorkerOptions.workerSrc =
        "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js";
}

// ======================================================
// INDICADORES E BOTOES
// ======================================================

function atualizarMensagem(mensagem) {
    texto("mensagemStatus", mensagem);
}

function atualizarIndicadores() {
    texto(
        "totalPDFs",
        arquivosProduto.length + arquivosCaixa.length
    );

    texto(
        "totalOrganizadas",
        notasOrganizadas.filter(x => x.arquivoProduto).length
    );

    texto(
        "totalPendencias",
        pendenciasFaturamento.length +
        pendenciasDocumentais.length
    );

    texto(
        "totalPedidos",
        relacionamentosOracle.length
    );
}

function atualizarBotoes() {
    const ocupado = consultando || processando;

    const botoes = [
        "btnConsultarOracle",
        "btnOrganizar",
        "btnAtualizarPendencias",
        "btnConsultarRomaneio",
        "btnLimparRomaneio",
        "btnLimpar"
    ];

    botoes.forEach(id => {
        if (el(id)) el(id).disabled = ocupado;
    });

    if (el("btnGerarPDF")) {
        el("btnGerarPDF").disabled =
            ocupado ||
            !notasOrganizadas.some(x => x.arquivoProduto);
    }

    if (el("btnOrganizarRomaneio")) {
        el("btnOrganizarRomaneio").disabled =
            ocupado || registrosRomaneio.length === 0;
    }
}

// ======================================================
// NORMALIZAR NOTAS
// ======================================================

function normalizarNota(valor) {
    const valorTexto = String(valor ?? "").trim();

    if (!/^\d+$/.test(valorTexto)) return "";

    return valorTexto.replace(/^0+(?=\d)/, "");
}

function naoFaturada(valor) {
    return String(valor ?? "")
        .trim()
        .toUpperCase() === "NÃO FATURADA";
}

// ======================================================
// IDENTIFICAR NUMERO DA NF
// ======================================================

function identificarNumero(conteudo, nomeArquivo) {
    const solumax = nomeArquivo.match(
        /^998_0*(\d+)_\d+\.pdf$/i
    );

    if (solumax) {
        return normalizarNota(solumax[1]);
    }

    const trecho = conteudo
        .replace(/\s+/g, " ")
        .match(/CHAVE DE ACESSO([\s\S]{0,150})/i);

    if (trecho) {
        let chave = "";

        for (const grupo of trecho[1].match(/\d+/g) || []) {
            chave += grupo;
            if (chave.length >= 44) break;
        }

        if (chave.length === 44) {
            return normalizarNota(chave.substring(25, 34));
        }
    }

    const alternativo = nomeArquivo.match(
        /^NF[_\-\s]*(\d{1,9})\.pdf$/i
    );

    return alternativo
        ? normalizarNota(alternativo[1])
        : "";
}

// ======================================================
// LER PDF
// ======================================================

async function lerNumeroPDF(arquivo) {
    const bytes = await arquivo.arrayBuffer();

    const documento = await pdfjsLib.getDocument({
        data: new Uint8Array(bytes)
    }).promise;

    try {
        let conteudo = "";

        const limite = Math.min(documento.numPages, 3);

        for (let i = 1; i <= limite; i++) {
            const pagina = await documento.getPage(i);
            const textoPagina = await pagina.getTextContent();

            conteudo += " " +
                textoPagina.items.map(x => x.str).join(" ");
        }

        return identificarNumero(conteudo, arquivo.name);

    } finally {
        await documento.destroy();
    }
}

// ======================================================
// IMPORTAR PDFS
// ======================================================

async function importarArquivos(evento, tipo) {
    if (processando || consultando) return;

    const selecionados = Array.from(
        evento.target.files || []
    );

    if (!selecionados.length) return;

    const destino = tipo === "PRODUTO"
        ? arquivosProduto
        : arquivosCaixa;

    processando = true;
    atualizarBotoes();

    let adicionados = 0;
    let semIdentificacao = 0;
    let erros = 0;

    try {
        configurarPDF();

        for (const arquivo of selecionados) {
            const existe = destino.some(x =>
                x.nome === arquivo.name &&
                x.tamanho === arquivo.size &&
                x.modificado === arquivo.lastModified
            );

            if (existe) continue;

            atualizarMensagem(
                "Importando: " + arquivo.name
            );

            try {
                const numero = await lerNumeroPDF(arquivo);

                destino.push({
                    arquivo,
                    nome: arquivo.name,
                    tamanho: arquivo.size,
                    modificado: arquivo.lastModified,
                    numero,
                    tipo
                });

                adicionados++;

                if (!numero) semIdentificacao++;

            } catch (erro) {
                console.error(arquivo.name, erro);
                erros++;
            }
        }

        texto(
            "statusProduto",
            `${arquivosProduto.length} PDFs importados`
        );

        texto(
            "statusCaixa",
            `${arquivosCaixa.length} PDFs importados`
        );

        limparResultados();
        renderizarRomaneio();

        atualizarMensagem(
            `${adicionados} PDFs adicionados. ` +
            `${semIdentificacao} sem identificação. ` +
            `${erros} erros.`
        );

    } catch (erro) {
        atualizarMensagem(erro.message);

    } finally {
        processando = false;
        atualizarBotoes();
        evento.target.value = "";
    }
}

// ======================================================
// CONSULTAR ORACLE
// ======================================================

async function consultarOracle() {
    if (consultando || processando) return false;

    consultando = true;
    atualizarBotoes();

    texto("statusOracle", "Consultando Oracle...");

    try {
        const resposta = await fetch(API_ORACLE, {
            cache: "no-store"
        });

        if (!resposta.ok) {
            throw new Error(`HTTP ${resposta.status}`);
        }

        const resultado = await resposta.json();

        if (
            resultado.sucesso !== true ||
            !Array.isArray(resultado.dados)
        ) {
            throw new Error("Resposta Oracle inválida.");
        }

        relacionamentosOracle = resultado.dados.map(x => ({
            NF_PROD: String(x.NF_PROD ?? "").trim(),
            NF_CX: String(x.NF_CX ?? "").trim()
        }));

        limparResultados();

        texto(
            "statusOracle",
            `${relacionamentosOracle.length} relacionamentos encontrados`
        );

        atualizarMensagem("Consulta Oracle concluída.");

        return true;

    } catch (erro) {
        console.error(erro);

        texto("statusOracle", "Erro na consulta Oracle.");
        atualizarMensagem(erro.message);

        return false;

    } finally {
        consultando = false;
        atualizarBotoes();
    }
}

// ======================================================
// LOCALIZAR ARQUIVOS
// ======================================================

function localizarArquivos(lista, numero) {
    const normalizado = normalizarNota(numero);

    return normalizado
        ? lista.filter(x => x.numero === normalizado)
        : [];
}

// ======================================================
// CONSULTAR ROMANEIO
// ======================================================

async function consultarRomaneio() {
    if (consultando || processando) return;

    const numero = el("numeroRomaneio")?.value.trim();

    if (!numero) {
        texto("statusRomaneio", "Informe o romaneio.");
        return;
    }

    consultando = true;

    registrosRomaneio = [];
    romaneioAtual = "";
    modoRomaneio = false;

    limparResultados();
    renderizarRomaneio();
    atualizarBotoes();

    texto("statusRomaneio", "Consultando romaneio...");

    try {
        const resposta = await fetch(
            API_ROMANEIO +
            "?romaneio=" +
            encodeURIComponent(numero),
            { cache: "no-store" }
        );

        const resultado = await resposta.json();

        if (
            !resposta.ok ||
            resultado.sucesso !== true ||
            !Array.isArray(resultado.dados)
        ) {
            throw new Error(
                resultado.mensagem || "Erro na consulta."
            );
        }

        registrosRomaneio = resultado.dados.map(x => ({
            NF_PROD: String(x.NF_PROD ?? "").trim(),
            NF_CAIXA: String(x.NF_CAIXA ?? "").trim(),
            CAR_MOVE_ID: String(x.CAR_MOVE_ID ?? "").trim()
        }));

        romaneioAtual = numero;

        renderizarRomaneio();

        texto(
            "statusRomaneio",
            `${registrosRomaneio.length} registros encontrados.`
        );

    } catch (erro) {
        console.error(erro);
        texto("statusRomaneio", erro.message);

    } finally {
        consultando = false;
        atualizarBotoes();
    }
}

// ======================================================
// ANALISAR REGISTRO
// ======================================================

function analisarRegistroRomaneio(registro) {
    const produto = normalizarNota(registro.NF_PROD);

    const caixaNaoFaturada = naoFaturada(
        registro.NF_CAIXA
    );

    const caixa = caixaNaoFaturada
        ? ""
        : normalizarNota(registro.NF_CAIXA);

    const pdfsProduto = localizarArquivos(
        arquivosProduto,
        produto
    );

    const pdfsCaixa = localizarArquivos(
        arquivosCaixa,
        caixa
    );

    const statusProduto = !produto
        ? "NF INVÁLIDA"
        : pdfsProduto.length === 0
            ? "PDF NÃO ENCONTRADO"
            : pdfsProduto.length > 1
                ? "PDF DUPLICADO"
                : "LOCALIZADO";

    const statusCaixa = caixaNaoFaturada
        ? "NÃO FATURADA"
        : !caixa
            ? "NF INVÁLIDA"
            : pdfsCaixa.length === 0
                ? "PDF NÃO ENCONTRADO"
                : pdfsCaixa.length > 1
                    ? "PDF DUPLICADO"
                    : "LOCALIZADO";

    return {
        produto,
        caixa,
        pdfsProduto,
        pdfsCaixa,
        statusProduto,
        statusCaixa,
        caixaNaoFaturada
    };
}

// ======================================================
// RENDERIZAR ROMANEIO
// ======================================================

function renderizarRomaneio() {
    const corpo = el("corpoRomaneio");

    if (!corpo) return;

    corpo.replaceChildren();

    texto("totalNotasRomaneio", registrosRomaneio.length);

    if (!registrosRomaneio.length) {
        mensagemTabela(
            "corpoRomaneio",
            "Nenhum romaneio consultado.",
            5
        );

        texto("totalPDFsRomaneio", 0);
        texto("totalPendentesRomaneio", 0);
        return;
    }

    const localizados = new Set();
    let pendentes = 0;

    for (const registro of registrosRomaneio) {
        const analise = analisarRegistroRomaneio(registro);

        const tr = document.createElement("tr");

        [
            registro.NF_PROD,
            registro.NF_CAIXA,
            registro.CAR_MOVE_ID,
            analise.statusProduto,
            analise.statusCaixa
        ].forEach(valor => criarCelula(tr, valor));

        if (analise.statusProduto === "LOCALIZADO") {
            localizados.add(analise.pdfsProduto[0].arquivo);
        } else {
            pendentes++;
        }

        if (analise.statusCaixa === "LOCALIZADO") {
            localizados.add(analise.pdfsCaixa[0].arquivo);
        } else if (!analise.caixaNaoFaturada) {
            pendentes++;
        }

        tr.style.backgroundColor =
            analise.statusProduto === "LOCALIZADO" &&
            (
                analise.statusCaixa === "LOCALIZADO" ||
                analise.caixaNaoFaturada
            )
                ? "#eaf8ef"
                : "#fff8df";

        corpo.appendChild(tr);
    }

    texto("totalPDFsRomaneio", localizados.size);
    texto("totalPendentesRomaneio", pendentes);
}

// ======================================================
// VALIDAR USO DAS CAIXAS
// ======================================================

function validarUsoCaixas() {
    const uso = new Map();

    for (const item of notasOrganizadas) {
        if (!item.arquivoCaixa) continue;

        const caixa = normalizarNota(item.caixa);

        uso.set(caixa, (uso.get(caixa) || 0) + 1);
    }

    for (const item of notasOrganizadas) {
        if (!item.arquivoCaixa) continue;

        const caixa = normalizarNota(item.caixa);

        if (uso.get(caixa) > 1) {
            item.arquivoCaixa = null;
            item.status = "CAIXA COM VÍNCULO MÚLTIPLO";

            pendenciasDocumentais.push({
                produto: item.produto,
                caixa: item.caixa,
                status: item.status
            });
        }
    }
}

// ======================================================
// ORGANIZAR RELACIONAMENTOS
// ======================================================

function montarFila(registros, somenteImportados) {
    const vinculos = new Map();

    for (const registro of registros) {
        const produto = normalizarNota(registro.NF_PROD);

        if (!produto) continue;

        if (!vinculos.has(produto)) {
            vinculos.set(produto, []);
        }

        vinculos.get(produto).push(
            registro.NF_CAIXA ?? registro.NF_CX ?? ""
        );
    }

    const produtos = somenteImportados
        ? [...new Set(
            arquivosProduto
                .map(x => normalizarNota(x.numero))
                .filter(Boolean)
        )]
        : [...vinculos.keys()];

    for (const produto of produtos) {
        const pdfsProduto = localizarArquivos(
            arquivosProduto,
            produto
        );

        const caixas = vinculos.get(produto) || [];

        const caixasDistintas = [
            ...new Set(
                caixas.map(x =>
                    naoFaturada(x)
                        ? "NÃO FATURADA"
                        : normalizarNota(x)
                )
            )
        ];

        const item = {
            produto,
            caixa: caixas[0] || "",
            arquivoProduto: null,
            arquivoCaixa: null,
            status: ""
        };

        if (pdfsProduto.length !== 1) {
            item.status = pdfsProduto.length > 1
                ? "PDF PRODUTO DUPLICADO"
                : "PDF PRODUTO NÃO ENCONTRADO";

            pendenciasDocumentais.push({
                produto,
                caixa: item.caixa,
                status: item.status
            });

            notasOrganizadas.push(item);
            continue;
        }

        item.arquivoProduto = pdfsProduto[0].arquivo;

        if (caixasDistintas.length === 0) {
            item.status = "SEM VÍNCULO ORACLE";
            notasOrganizadas.push(item);
            continue;
        }

        if (caixasDistintas.length > 1) {
            item.status = "VÍNCULO AMBÍGUO";

            pendenciasDocumentais.push({
                produto,
                caixa: caixasDistintas.join(", "),
                status: item.status
            });

            notasOrganizadas.push(item);
            continue;
        }

        if (caixasDistintas[0] === "NÃO FATURADA") {
            item.caixa = "NÃO FATURADA";
            item.status = "AGUARDANDO FATURAMENTO";

            pendenciasFaturamento.push({
                produto,
                caixa: item.caixa,
                status: item.status,
                selecionado: false
            });

            notasOrganizadas.push(item);
            continue;
        }

        const caixa = caixasDistintas[0];

        const pdfsCaixa = localizarArquivos(
            arquivosCaixa,
            caixa
        );

        if (pdfsCaixa.length === 1) {
            item.arquivoCaixa = pdfsCaixa[0].arquivo;
            item.status = "PRONTO";

        } else {
            item.status = pdfsCaixa.length > 1
                ? "PDF CAIXA DUPLICADO"
                : "CAIXA NÃO ENCONTRADA";

            pendenciasDocumentais.push({
                produto,
                caixa: item.caixa,
                status: item.status
            });
        }

        notasOrganizadas.push(item);
    }

    validarUsoCaixas();

    notasOrganizadas.sort((a, b) =>
        a.produto.localeCompare(
            b.produto,
            "pt-BR",
            { numeric: true }
        )
    );

    renderizarNotas();
    renderizarPendencias();
    atualizarIndicadores();
}

// ======================================================
// ORGANIZAR TODAS AS NOTAS
// ======================================================

async function organizarNotas() {
    if (consultando || processando) return;

    if (!relacionamentosOracle.length) {
        const sucesso = await consultarOracle();
        if (!sucesso) return;
    }

    processando = true;
    atualizarBotoes();

    try {
        limparResultados();
        modoRomaneio = false;

        const registros = relacionamentosOracle.map(x => ({
            NF_PROD: x.NF_PROD,
            NF_CAIXA: x.NF_CX
        }));

        montarFila(registros, true);

        atualizarMensagem(
            `${notasOrganizadas.length} notas organizadas.`
        );

    } catch (erro) {
        console.error(erro);
        atualizarMensagem(erro.message);

    } finally {
        processando = false;
        atualizarBotoes();
    }
}

// ======================================================
// ORGANIZAR POR ROMANEIO
// ======================================================

async function organizarRomaneio() {
    if (consultando || processando) return;

    if (!registrosRomaneio.length) {
        alert("Consulte um romaneio primeiro.");
        return;
    }

    processando = true;
    atualizarBotoes();

    let gerar = false;

    try {
        limparResultados();

        modoRomaneio = true;

        montarFila(registrosRomaneio, false);

        gerar = notasOrganizadas.some(
            x => x.arquivoProduto
        );

        atualizarMensagem(
            `Romaneio ${romaneioAtual} organizado.`
        );

    } catch (erro) {
        console.error(erro);
        atualizarMensagem(erro.message);

    } finally {
        processando = false;
        atualizarBotoes();
    }

    if (gerar) {
        const sucesso = await gerarPDFConsolidado();

        texto(
            "statusRomaneio",
            sucesso
                ? "PDF do romaneio gerado."
                : "Falha ao gerar PDF."
        );
    }
}

// ======================================================
// RENDERIZAR NOTAS
// ======================================================

function renderizarNotas() {
    const corpo = el("corpoTabela");
    if (!corpo) return;

    corpo.replaceChildren();

    if (!notasOrganizadas.length) {
        mensagemTabela(
            "corpoTabela",
            "Nenhuma nota organizada.",
            3
        );
        return;
    }

    for (const item of notasOrganizadas) {
        const tr = document.createElement("tr");

        [
            item.produto,
            item.caixa,
            item.status
        ].forEach(x => criarCelula(tr, x));

        tr.style.backgroundColor =
            item.status === "PRONTO"
                ? "#eaf8ef"
                : /DUPLICADO|AMBÍGUO|MÚLTIPLO/.test(item.status)
                    ? "#fff0ed"
                    : "#fff8df";

        corpo.appendChild(tr);
    }
}

// ======================================================
// PENDENCIAS
// ======================================================

function renderizarPendencias() {
    const corpo = el("corpoPendencias");
    if (!corpo) return;

    corpo.replaceChildren();

    if (!pendenciasFaturamento.length) {
        mensagemTabela(
            "corpoPendencias",
            "Nenhuma pendência identificada.",
            4
        );
        return;
    }

    for (const item of pendenciasFaturamento) {
        const tr = document.createElement("tr");

        const td = document.createElement("td");
        const checkbox = document.createElement("input");

        checkbox.type = "checkbox";
        checkbox.checked = item.selecionado;

        checkbox.addEventListener("change", () => {
            item.selecionado = checkbox.checked;
        });

        td.appendChild(checkbox);
        tr.appendChild(td);

        [
            item.produto,
            item.caixa,
            item.status
        ].forEach(x => criarCelula(tr, x));

        corpo.appendChild(tr);
    }
}

function selecionarTodas() {
    const selecionar = pendenciasFaturamento.some(
        x => !x.selecionado
    );

    pendenciasFaturamento.forEach(x => {
        x.selecionado = selecionar;
    });

    renderizarPendencias();
}

function exportarPendencias() {
    const selecionadas = pendenciasFaturamento.filter(
        x => x.selecionado
    );

    if (!selecionadas.length) {
        alert("Selecione as pendências.");
        return;
    }

    const linhas = [
        ["NF_PRODUTO", "NF_CAIXA", "STATUS"],
        ...selecionadas.map(x => [
            x.produto,
            x.caixa,
            x.status
        ])
    ];

    const csv = linhas
        .map(linha =>
            linha.map(valor =>
                '"' + String(valor).replace(/"/g, '""') + '"'
            ).join(";")
        )
        .join("\r\n");

    const blob = new Blob(
        ["\uFEFF" + csv],
        { type: "text/csv;charset=utf-8" }
    );

    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");

    link.href = url;
    link.download = "Pendencias_Faturamento.csv";

    document.body.appendChild(link);
    link.click();
    link.remove();

    setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function prepararEmail() {
    const selecionadas = pendenciasFaturamento.filter(
        x => x.selecionado
    );

    if (!selecionadas.length) {
        alert("Selecione as notas.");
        return;
    }

    const assunto =
        "Pendências de Faturamento - Caixas Retornáveis";

    const lista = selecionadas
        .map(x => "NF Produto: " + x.produto)
        .join("\n");

    const corpo =
        "Bom dia, pessoal!\n\n" +
        "Segue relação de notas aguardando faturamento:\n\n" +
        lista +
        "\n\nSolicitamos verificar o faturamento.\n\nObrigado!";

    const url =
        "mailto:?subject=" +
        encodeURIComponent(assunto) +
        "&body=" +
        encodeURIComponent(corpo);

    if (url.length > 1800) {
        atualizarMensagem(
            "Exporte o CSV e anexe ao e-mail."
        );
        return;
    }

    window.location.href = url;
}

// ======================================================
// GERAR PDF CONSOLIDADO
// ======================================================

async function gerarPDFConsolidado() {
    if (processando || consultando) return false;

    const documentos = notasOrganizadas.filter(
        x => x.arquivoProduto
    );

    if (!documentos.length) {
        alert("Nenhum PDF disponível.");
        return false;
    }

    processando = true;
    atualizarBotoes();

    try {
        configurarPDF();

        const final = await PDFLib.PDFDocument.create();

        let quantidade = 0;

        for (const item of documentos) {
            const arquivos = [item.arquivoProduto];

            if (item.arquivoCaixa) {
                arquivos.push(item.arquivoCaixa);
            }

            for (const arquivo of arquivos) {
                const bytes = await arquivo.arrayBuffer();

                const origem =
                    await PDFLib.PDFDocument.load(bytes);

                const paginas = await final.copyPages(
                    origem,
                    origem.getPageIndices()
                );

                paginas.forEach(p => final.addPage(p));

                quantidade++;
            }
        }

        const bytes = await final.save();

        const blob = new Blob(
            [bytes],
            { type: "application/pdf" }
        );

        const url = URL.createObjectURL(blob);
        const link = document.createElement("a");

        link.href = url;

        link.download = modoRomaneio && romaneioAtual
            ? "Romaneio_" +
              romaneioAtual.replace(/[^a-zA-Z0-9_-]/g, "_") +
              ".pdf"
            : "Notas_Organizadas.pdf";

        document.body.appendChild(link);
        link.click();
        link.remove();

        setTimeout(() => URL.revokeObjectURL(url), 60000);

        atualizarMensagem(
            `${quantidade} documentos incluídos no PDF.`
        );

        return true;

    } catch (erro) {
        console.error(erro);
        atualizarMensagem(erro.message);
        return false;

    } finally {
        processando = false;
        atualizarBotoes();
    }
}

// ======================================================
// LIMPAR RESULTADOS
// ======================================================

function limparResultados() {
    notasOrganizadas = [];
    pendenciasFaturamento = [];
    pendenciasDocumentais = [];

    renderizarNotas();
    renderizarPendencias();
    atualizarIndicadores();
    atualizarBotoes();
}

function limparRomaneio() {
    if (consultando || processando) return;

    registrosRomaneio = [];
    romaneioAtual = "";
    modoRomaneio = false;

    if (el("numeroRomaneio")) {
        el("numeroRomaneio").value = "";
    }

    texto(
        "statusRomaneio",
        "Aguardando número do romaneio."
    );

    limparResultados();
    renderizarRomaneio();
}

function limparTudo() {
    if (consultando || processando) return;

    arquivosProduto.length = 0;
    arquivosCaixa.length = 0;

    relacionamentosOracle = [];
    registrosRomaneio = [];

    romaneioAtual = "";
    modoRomaneio = false;

    if (el("inputProduto")) el("inputProduto").value = "";
    if (el("inputCaixa")) el("inputCaixa").value = "";
    if (el("numeroRomaneio")) el("numeroRomaneio").value = "";

    texto("statusProduto", "Nenhum arquivo selecionado");
    texto("statusCaixa", "Nenhum arquivo selecionado");
    texto("statusOracle", "Aguardando consulta.");
    texto("statusRomaneio", "Aguardando romaneio.");

    limparResultados();
    renderizarRomaneio();

    atualizarMensagem("Arquivos removidos.");
}

// ======================================================
// ROMANEIOS PLATINUM
// ======================================================

function renderizarRomaneiosPlatinum() {
    const corpo = el("corpoPlatinum");
    if (!corpo) return;

    corpo.replaceChildren();

    if (!romaneiosPlatinum.length) {
        mensagemTabela(
            "corpoPlatinum",
            "Nenhum romaneio Platinum encontrado.",
            2
        );
        return;
    }

    const ordenados = [...romaneiosPlatinum].sort(
        (a, b) =>
            String(a.CAR_MOVE_ID).localeCompare(
                String(b.CAR_MOVE_ID),
                "pt-BR",
                { numeric: true }
            )
    );

    for (const item of ordenados) {
        const tr = document.createElement("tr");

        criarCelula(tr, item.CAR_MOVE_ID);

        const quantidade = Number(item.QTD_NF);

        criarCelula(
            tr,
            Number.isFinite(quantidade)
                ? quantidade.toLocaleString("pt-BR")
                : "Não informado"
        );

        corpo.appendChild(tr);
    }
}

async function carregarRomaneiosPlatinum() {
    if (carregandoPlatinum || !el("corpoPlatinum")) {
        return;
    }

    carregandoPlatinum = true;

    if (!romaneiosPlatinum.length) {
        mensagemTabela(
            "corpoPlatinum",
            "Consultando romaneios Platinum...",
            2
        );
    }

    const controlador = new AbortController();

    const limite = setTimeout(
        () => controlador.abort(),
        30000
    );

    try {
        const resposta = await fetch(API_PLATINUM, {
            cache: "no-store",
            signal: controlador.signal
        });

        if (!resposta.ok) {
            throw new Error(
                `HTTP ${resposta.status}`
            );
        }

        const resultado = await resposta.json();

        if (
            resultado.sucesso !== true ||
            !Array.isArray(resultado.dados)
        ) {
            throw new Error("Resposta Platinum inválida.");
        }

        romaneiosPlatinum = resultado.dados.map(x => ({
            CAR_MOVE_ID: String(x.CAR_MOVE_ID ?? "").trim(),
            QTD_NF: x.QTD_NF
        }));

        renderizarRomaneiosPlatinum();

        console.log(
            "Romaneios Platinum:",
            romaneiosPlatinum.length
        );

    } catch (erro) {
        console.error(erro);

        if (!romaneiosPlatinum.length) {
            mensagemTabela(
                "corpoPlatinum",
                "Erro ao consultar romaneios.",
                2
            );
        }

    } finally {
        clearTimeout(limite);
        carregandoPlatinum = false;
    }
}

// ======================================================
// REGISTRAR TODOS OS EVENTOS
// ======================================================

function registrarEventos() {
    evento(
        "inputProduto",
        "change",
        e => importarArquivos(e, "PRODUTO")
    );

    evento(
        "inputCaixa",
        "change",
        e => importarArquivos(e, "CAIXA")
    );

    evento("btnConsultarOracle", "click", consultarOracle);
    evento("btnOrganizar", "click", organizarNotas);
    evento("btnLimpar", "click", limparTudo);
    evento("btnGerarPDF", "click", gerarPDFConsolidado);

    evento(
        "btnAtualizarPendencias",
        "click",
        async () => {
            const sucesso = await consultarOracle();
            if (sucesso) await organizarNotas();
        }
    );

    evento("btnSelecionarTodas", "click", selecionarTodas);

    evento(
        "btnExportarPendencias",
        "click",
        exportarPendencias
    );

    evento(
        "btnEmailFaturamento",
        "click",
        prepararEmail
    );

    evento(
        "btnConsultarRomaneio",
        "click",
        consultarRomaneio
    );

    evento(
        "btnOrganizarRomaneio",
        "click",
        organizarRomaneio
    );

    evento(
        "btnLimparRomaneio",
        "click",
        limparRomaneio
    );

    evento("numeroRomaneio", "keydown", e => {
        if (e.key === "Enter") consultarRomaneio();
    });
}

// ======================================================
// INICIALIZACAO
// ======================================================

function inicializar() {
    if (inicializado) return;
    inicializado = true;

    registrarEventos();

    atualizarIndicadores();
    atualizarBotoes();
    renderizarRomaneio();

    atualizarMensagem(
        "Sistema pronto. Importe os PDFs e consulte o Oracle."
    );

    carregarRomaneiosPlatinum();

    if (atualizacaoPlatinum !== null) {
        clearInterval(atualizacaoPlatinum);
    }

    atualizacaoPlatinum = setInterval(
        carregarRomaneiosPlatinum,
        INTERVALO_PLATINUM
    );

    console.log("OrganizadorNF iniciado com sucesso.");
}

if (document.readyState === "loading") {
    document.addEventListener(
        "DOMContentLoaded",
        inicializar,
        { once: true }
    );
} else {
    inicializar();
}