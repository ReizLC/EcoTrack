const formulario = document.getElementById("formulario");
const tabela = document.getElementById("registros");
const mensagem = document.getElementById("mensagem-formulario");

formulario.addEventListener("submit", function(event) {
    event.preventDefault();
    mensagem.textContent = "";
    mensagem.className = "form-message";

    const data = document.getElementById("data").value;
    const area = document.getElementById("area").value;
    const material = document.getElementById("material").value;
    const responsavel = document.getElementById("responsavel").value.trim();
    const bruto = Number(document.getElementById("bruto").value);
    const tara = Number(document.getElementById("tara").value);
    const empilhador = document.getElementById("empilhador").value.trim();
    const observacao = document.getElementById("observacao").value.trim();

    if (!Number.isFinite(bruto) || !Number.isFinite(tara) || bruto < tara) {
        mensagem.textContent = "Confira os pesos: o bruto precisa ser maior ou igual à tara.";
        mensagem.classList.add("error");
        document.getElementById("bruto").focus();
        return;
    }

    const liquido = bruto - tara;
    const linha = document.createElement("tr");

    const valores = [
        data,
        area,
        material,
        responsavel || "—",
        bruto.toFixed(2),
        tara.toFixed(2),
        liquido.toFixed(2)
    ];

    valores.forEach(function(valor) {
        const celula = document.createElement("td");
        celula.textContent = valor;
        linha.appendChild(celula);
    });

    tabela.prepend(linha);

    console.log({
        data,
        area,
        material,
        responsavel: responsavel || null,
        bruto,
        tara,
        liquido,
        empilhador,
        observacao
    });

    formulario.reset();
    mensagem.textContent = "Movimentação registrada.";
    mensagem.classList.add("success");
});