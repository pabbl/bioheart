# BIOHEART

[**Jogar no navegador**](https://pabbl.github.io/bioheart/) · [Guia da campanha](docs/GUIA.md) · [Versões](CHANGELOG.md)

Três doses, 55 pessoas e um vigia na Feira da Baixada. Escolha onde começar o surto e tente converter 24 pessoas antes que a cidade feche o cerco. Se a horda ficar espalhada, use a Sirene para atrair os zumbis de volta. Guarde a Ruptura para quando um zumbi estiver no meio deles.

[![Horda atravessando a praça da Feira da Baixada](docs/feira.gif)](https://pabbl.github.io/bioheart/)

## Da Feira a Berlim

Cada vitória abre o próximo mapa. O dinheiro entra sozinho no caixa da partida. Gaste no Lab para segurar o surto agora ou leve o saldo para a Loja e melhore a próxima tentativa.

Em Berlim, a Sentinela cura de mais longe. Se ela chegar perto de um grupo que você acabou de infectar, pode interromper a cadeia.

![A Sentinela chega a Berlim e o jogo anuncia o alcance da cura](docs/berlim.gif)

## Controles

Clique ou toque em um civil para aplicar a dose. Em telas estreitas, arraste o mapa para ver o resto do bairro. Para usar um Especial, equipe-o na Loja e ative o botão antes de escolher o alvo. Ele consome uma dose.

| Tecla | Ação |
| --- | --- |
| Setas ou WASD | Mover a mira |
| Tab | Alternar entre alvos |
| Enter ou Espaço | Confirmar |
| Z, X, C, B | Sirene, Ruptura, Frenesi, Rastro |
| V, G | Abrir o Lab, ativar o Especial |
| Esc | Cancelar a mira ou pausar |
| F, M | Mudar velocidade, ligar ou desligar som |

O progresso fica no navegador, em `breu.save`. O site publicado e o servidor local usam armazenamentos separados. Em Configurações você pode trocar o idioma, ajustar música e efeitos separadamente ou reduzir o movimento.

## Rodar localmente

Com Node.js 24, na raiz do projeto, execute `npm run serve` e abra [127.0.0.1:8137](http://127.0.0.1:8137/). O servidor entrega os módulos ES diretamente. Não há etapa de instalação ou compilação.

A simulação em [src/sim](src/sim) avança a 60 passos por segundo. [src/main.js](src/main.js) recebe os comandos e distribui os eventos ao Canvas 2D e ao Web Audio. Os mapas ficam em [src/levels](src/levels) e os textos em [src/ui/strings](src/ui/strings).

## Testes

```sh
npm test
npm run smoke
npm run acceptance
node tools/paired.mjs porto > porto.tsv
```

Os testes de navegador abrem um perfil temporário do Chrome. Se necessário, defina `CHROME` com o caminho do executável. O último comando compara sete estratégias automáticas em 20 seeds iguais. Omita `porto` para rodar as cinco fases.

Para reproduzir uma partida, abra [o jogo com seed fixa](https://pabbl.github.io/bioheart/?seed=1907). Use a mesma fase, melhorias e comandos nos mesmos passos da simulação. Ao relatar um problema, inclua a versão, o navegador, a fase e os passos até a falha.

## Distribuição e créditos

A branch `gh-pages` contém `index.html`, `css/`, `src/`, `.nojekyll`, `LICENSE` e `docs/licenses/`. Para hospedar em outro endereço, extraia o ZIP da [última versão](https://github.com/pabbl/bioheart/releases/latest) na pasta pública de um servidor HTTP.

Criado por [@pabbl](https://github.com/pabbl). Código e recursos originais sob a [licença MIT](LICENSE). A fonte [Creepster](docs/licenses/Creepster-SOURCE.md), de Font Diner, mantém a [SIL OFL 1.1](docs/licenses/Creepster-OFL.txt). A [foto do perfil](https://github.com/pabbl) identifica o autor no menu e fica fora da licença do código.
