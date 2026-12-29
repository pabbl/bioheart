# BIOHEART

Jogo de estratégia em pixel art em que você é a infecção. Você tem três doses para começar um surto no meio da feira. Depois disso, a horda anda sozinha, e o seu trabalho é decidir onde ela explode.

**[Jogar no navegador](https://pabbl.github.io/bioheart/)** (computador ou celular, em português ou inglês)

[![Uma Ruptura e um Frenesi levam o surto pela Orla do Rio](docs/horda.gif)](https://pabbl.github.io/bioheart/)

Nesta partida na Orla do Rio, uma Ruptura seguida de Frenesi levou o surto de 15 para 52 infectados em dez segundos. Os GIFs desta página estão acelerados.

## Como funciona

Aplique uma dose em um civil. Ele vira zumbi, morde quem alcançar e morre em pouco tempo, então a cadeia só continua se houver gente por perto. Cada conversão rende R$ 2.

Gaste esse dinheiro durante a partida em habilidades e mutações, ou leve o saldo para a Loja e comece a próxima tentativa mais forte. Enquanto isso, o alerta da cidade sobe. Aos 100%, o cordão sanitário fecha o bairro.

![A primeira dose na Feira da Baixada](docs/feira.gif)

| Habilidade | Tecla | Para que serve |
| --- | --- | --- |
| Sirene | <kbd>Z</kbd> | Chama a horda para um ponto do mapa |
| Ruptura | <kbd>X</kbd> | Sacrifica um zumbi e infecta quem está em volta |
| Frenesi | <kbd>C</kbd> | Deixa a horda 50% mais rápida por 4 segundos |
| Rastro | <kbd>B</kbd> | Deixa uma poça que infecta o primeiro civil que passar |

## Fases

São cinco mapas, da Feira da Baixada a Berlim. Vencer um abre o seguinte, e os que você já venceu podem ser repetidos. Cada mapa tem três missões, como derrubar dois defensores ou vencer sem usar poderes. Cada uma paga uma vez em cada modo.

![Tela de fases com três mapas abertos e dois sem sinal](docs/fases.png)

### A cidade revida

| Defensor | O que faz | Mordidas para cair |
| --- | --- | --- |
| Vigia | Atira em um zumbi por vez, a média distância | 2 |
| Guarda de choque | Chega perto e acerta até três zumbis juntos | 3 |
| Atirador | Mira do outro lado do mapa; a linha vermelha mostra de onde | 1 |

Uma mordida interrompe a mira. O defensor que cai levanta como blindado, um zumbi que aguenta um tiro a mais.

Cada mapa também tem um chefe, que chega no meio da partida. Vença com ele na horda e ele vira um dos seus zumbis especiais, para usar em qualquer fase.

![Em Berlim, a horda derruba um atirador e infecta a Sentinela](docs/chefe.gif)

### Pesadelo

Depois de Berlim, as cinco fases abrem de novo com mais defensores, alerta mais rápido e meta maior. O prêmio é 50% maior e os recordes são separados.

Custos, tempos de recarga, melhorias e a vantagem de cada chefe estão no [guia da campanha](docs/GUIA.md).

## Controles

| | Mouse e toque | Teclado |
| --- | --- | --- |
| Mirar | Clique ou toque no alvo | Setas ou <kbd>WASD</kbd>; <kbd>Tab</kbd> troca de alvo |
| Confirmar | O próprio clique | <kbd>Enter</kbd> ou <kbd>Espaço</kbd> |
| Mover a câmera | Arraste, em telas estreitas | Segue o cursor |
| Abrir o Lab | Botão Lab | <kbd>V</kbd> |
| Dose especial | Botão Especial, depois o alvo | <kbd>G</kbd> |
| Cancelar a mira ou pausar | Botão direito, botão de pausa | <kbd>Esc</kbd> |
| Velocidade e som | Botões do painel | <kbd>F</kbd> e <kbd>M</kbd> |

O progresso fica salvo no próprio navegador. Limpar os dados do site apaga a campanha.

## Rodar localmente

Precisa de Node.js 24. Não há dependências para instalar nem etapa de build.

```sh
git clone https://github.com/pabbl/bioheart.git
cd bioheart
npm run serve
```

Abra <http://127.0.0.1:8137>. Abrir o `index.html` direto do disco não funciona, porque o navegador bloqueia módulos ES em `file://`.

## Código

JavaScript puro, Canvas 2D e Web Audio. Mapas, sprites e sons são gerados pelo código.

| Pasta | O que tem |
| --- | --- |
| [`src/sim`](src/sim) | Regras do jogo, a 60 passos por segundo, sem DOM nem relógio |
| [`src/levels`](src/levels) | Os cinco mapas, em dados, e a regra do Pesadelo |
| [`src/render`](src/render) | Cidade, personagens, luz e efeitos |
| [`src/audio`](src/audio) | Música e efeitos sonoros |
| [`src/ui`](src/ui) | Telas, painel e textos nos dois idiomas |
| [`src/persist`](src/persist) | Save, compras e sincronização entre abas |

Um defensor, uma missão ou um especial novo é uma entrada de tabela em `src/sim` (`config.js`, `missoes.js` e `catalogo.js`), mais o texto nos dois idiomas.

A simulação recebe comandos e devolve eventos. A mesma seed com os mesmos comandos dá sempre a mesma partida, e é assim que os testes medem o equilíbrio das fases. Para fixar a seed no jogo, use `?seed=1907` no endereço.

## Testes

```sh
npm test              # regras, save e entrada
npm run smoke         # joga pela interface, no Chrome
npm run acceptance    # conteúdo das cinco fases, no Chrome
npm run equilibrio    # taxa de vitória dos jogadores automáticos
npm run curva         # dificuldade por fase; aceita fase, partidas e "pesadelo"
```

O smoke aceita o nome de um roteiro, como `npm run smoke -- fases`. Se o Chrome não estiver no lugar padrão, aponte a variável `CHROME` para o executável.

Achou um bug? [Abra uma issue](https://github.com/pabbl/bioheart/issues) com o navegador, a fase e o que você fez antes de acontecer.

## Licença

Código e arte sob a [licença MIT](LICENSE). A fonte [Creepster](docs/licenses/Creepster-SOURCE.md), da Font Diner, usa a [SIL Open Font License 1.1](docs/licenses/Creepster-OFL.txt). A foto de perfil no menu não faz parte da licença.

Feito por [@pabbl](https://github.com/pabbl).
