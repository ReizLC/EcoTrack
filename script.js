
const formulario = document.getElementById("formulario");
const tabela = document.getElementById("registros");

formulario.addEventListener("submit", function(event) {
    event.preventDefault();

    const data = document.getElementById("data").value;
    const area = document.getElementById("area").value;
    const material = document.getElementById("material").value;
    const responsavel = document.getElementById("responsavel").value;
    const bruto = Number(document.getElementById("bruto").value);
    const tara = Number(document.getElementById("tara").value);

    const empilhador = document.getElementById("empilhador").value;
    const observacao = document.getElementById("observacao").value;

    if (bruto < tara) {
        alert("O peso bruto não pode ser menor que a tara.");
        return;
    }

    const liquido = bruto - tara;

    const linha = document.createElement("tr");

    const valores = [
        data,
        area,
        material,
        responsavel,
        liquido.toFixed(2) + " kg"
    ];

    valores.forEach(function(valor) {
        const celula = document.createElement("td");
        celula.textContent = valor;
        linha.appendChild(celula);
    });

    tabela.appendChild(linha);

    console.log({
        data,
        area,
        material,
        responsavel,
        bruto,
        tara,
        liquido,
        empilhador,
        observacao
    });

    formulario.reset();

    alert("Movimentação registrada com sucesso!");
});
