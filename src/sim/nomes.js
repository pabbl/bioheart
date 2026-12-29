import { rand } from './rng.js';

const GIVEN = [
  'Alice', 'Amanda', 'Ana', 'Antônio', 'Beatriz', 'Bruno', 'Caio', 'Camila', 'Clara', 'Daniel',
  'Davi', 'Eduarda', 'Elisa', 'Felipe', 'Francisco', 'Gabriel', 'Helena', 'Iara', 'Joana', 'João',
  'Júlia', 'Laura', 'Leonardo', 'Lívia', 'Lúcia', 'Luís', 'Manuela', 'Marcelo', 'Maria', 'Mateus',
  'Miguel', 'Nina', 'Paulo', 'Pedro', 'Rafael', 'Regina', 'Rita', 'Rosa', 'Sofia', 'Tiago',
];
const FAMILY = ['Almeida', 'Barros', 'Costa', 'Lima', 'Mendes', 'Oliveira', 'Ramos', 'Santos', 'Silva', 'Sousa'];

export function nameCivilians(state, seed) {
  const names = GIVEN.flatMap((given) => FAMILY.map((family) => `${given} ${family}`));
  const random = { rng: seed >>> 0 };
  for (const civil of state.actors) {
    const index = Math.floor(rand(random) * names.length);
    civil.name = names[index] ?? `${GIVEN[civil.id % GIVEN.length]} Almeida ${civil.id}`;
    if (names.length) {
      names[index] = names.at(-1);
      names.pop();
    }
  }
}
