// Contrato entre simulação e apresentação. Só tipos (JSDoc).
// Forma escolhida: estado em dados puros + step() que devolve eventos. A alternativa (entidades com
// update/draw) misturaria simulação e desenho e impediria repetir partidas por seed + comandos.

/** @typedef {{x:number,y:number,w:number,h:number}} Rect  unidades = pixels do mundo (480x270) */

/**
 * @typedef {Object} LevelDef   src/levels/*.js, dados puros
 * @property {string} id  @property {string} name  @property {string} brief
 * @property {number} seed
 * @property {{id:string,name:string,type:CivilType,alert:number,spawn:{x:number,y:number}}} [boss]
 * @property {string} [vehicle]  chegada narrativa do primeiro reforço
 * @property {number} w  @property {number} h
 * @property {(Rect & {kind:'predio'|'muro'|'carro'|'barraca'})[]} obstacles  predio e muro bloqueiam visão
 * @property {(Rect & {id:number,name:string,breaker:{x:number,y:number}})[]} sectors  quarteirões, sem sobreposição
 * @property {{x:number,y:number,sector:number}[]} lamps
 * @property {{type:CivilType,count:number,area:Rect}[]} civilians
 * @property {{path:{x:number,y:number}[],type?:'vigia'|'choque'|'atirador'}[]} guards
 * @property {{id:string,n?:number}[]} [missions]  três por fase, regras em src/sim/missoes.js
 * @property {{x:number,y:number}} technicianSpawn
 * @property {number} doses  @property {number} cuts
 * @property {number} cutSeconds  @property {number} refundEvery  conversões para ganhar 1 corte
 * @property {[number,number,number]} stars  conversões para 1, 2 e 3 estrelas (stars[0] = meta)
 */

/** @typedef {'morador'|'entregador'|'feirante'|'guarda'} CivilType */
/** @typedef {'arrastado'|'disparado'|'estufado'|'berrante'} ZombieType */
/** @typedef {'touro'|'azinhavre'|'sino'|'fiscal-fantasma'|'capitao-cais'|'magnata'|'maestro'|'sentinela'} SpecialId  os cinco últimos vêm de chefes */

/**
 * @typedef {Object} Actor
 * @property {number} id
 * @property {'civil'|'zombie'|'guard'|'technician'} role
 * @property {CivilType|ZombieType|'vigia'|'tecnico'} type
 * @property {number} x  @property {number} y  centro nos pés
 * @property {number} dirX  @property {number} dirY  vetor unitário para onde olha (lanterna do vigia)
 * @property {boolean} moving
 * @property {'wander'|'flee'|'alert'|'stunned'|'incubating'|'hunt'|'patrol'|'aim'|'reload'|'walk'|'repair'} mode
 * @property {number} life  0..1, só zumbi (1 = recém-convertido); outros ficam em 1
 * @property {string} [bossId]  personagem fictício que substitui um dos civis da fase
 * @property {SpecialId} [specialId]  recruta especial após a conversão, somente um por partida
 * @property {boolean} [specialCandidate]  dose manual candidata durante a incubação
 */

/**
 * @typedef {Object} GameState   criado por createGame, mutado SOMENTE por step
 * @property {number} tick  60 por segundo
 * @property {number} rng   estado do gerador
 * @property {'playing'|'won'|'lost'} status
 * @property {Actor[]} actors   mortos saem da lista
 * @property {number[]} dark    por quarteirão: ticks restantes de apagão, 0 = aceso
 * @property {number} doses  @property {number} cuts
 * @property {number} converted   total de conversões
 * @property {number} totalCivilians
 * @property {number} stars  0..3 alcançadas até agora
 * @property {LevelDef} level
 * @property {SpecialId|null} specialId  recruta equipado para esta partida
 * @property {boolean} specialUsed  conversão especial escolhida pelo jogador já aconteceu
 * @property {boolean} bossArrived
 * @property {Actor|null} waitingBoss  civil reservado até a chegada, incluso no total
 * @property {boolean} containmentArrived
 */

/** @typedef {{type:'dose',actorId:number,special?:boolean}|{type:'cut',sector:number}|{type:'finish'}} Command  finish: só com stars>0 e sem infectado nem incubando */

/**
 * @typedef {{type:'dosed'|'converted'|'shot'|'died'|'burst'|'scream'|'whistle'|'cut'|'restored'|'refund'|'star'|'denied'|'won'|'lost',
 *            x?:number,y?:number,tx?:number,ty?:number,sector?:number,actorId?:number,stars?:number,specialId?:SpecialId,civilType?:CivilType}} GameEvent
 * 'shot' leva origem (x,y) e alvo (tx,ty).
 */

/**
 * @typedef {{fuse:number,strain:number,longdark:number,dose:number,rastroDenso:number,olfato:number,presa:number,saque:number}} Upgrades  níveis 0..2
 * @typedef {{version:3,campaignGeneration:number,money:number,upgrades:Upgrades,best:Record<string,{stars:number,converted:number,missions?:string[]}>,
 *            settings:{sound:boolean,motion:boolean,musicVolume:number,effectsVolume:number},specials:{unlocked:SpecialId[],equipped:SpecialId|null}}} SaveData
 */

// API da simulação (src/sim/index.js):
//   createGame(level: LevelDef, upgrades?: Upgrades, seed?: number, equippedSpecialId?: SpecialId|null): GameState
//   step(state: GameState, commands?: Command[]): GameEvent[]      avança 1 tick
//   sectorAt(level: LevelDef, x: number, y: number): number        -1 se rua sem quarteirão
//   canSee(level: LevelDef, ax,ay,bx,by): boolean
//   TICK_RATE = 60
// Níveis (src/levels/index.js):  export const LEVELS: LevelDef[]
// Progresso (src/persist/save.js):
//   defaultSave(): SaveData
//   loadSave(storage): SaveData            tolera ausente, corrompido ou versão desconhecida
//   writeSave(storage, data): boolean      false se o storage recusar
//   applyResult(data, levelId, {status,stars,converted}): {data: SaveData, gained: number}   puro
//   UPGRADES: {id:keyof Upgrades,name:string,text:string,cost:[number,number]}[]
//   buyUpgrade(data, id): SaveData|null    puro
//   buySpecial(data, id): SaveData|null    puro; desbloqueio único, dinheiro e posse mudam juntos
//   equipSpecial(data, id|null): SaveData|null    puro; null retorna dose comum, equipar não cobra
//   transactSpecial(storage, data, 'buy'|'equip', id): {ok:boolean,data:SaveData,reason?:'invalid'|'storage'}

// --- versão 2 (docs/VERSAO-2.md). Só acréscimos; vale sobre o que está acima onde houver conflito. ---
// CivilType ganha 'enfermeiro'|'seguranca'|'pregador'. ZombieType ganha 'cuspidor'|'brutamontes'|'chamador'.
// Actor.name: string (civil e infectado; nome próprio brasileiro, sem repetir na partida, escolhido pela seed).
// GameState ganha:
//   money: number            saldo da partida, inteiro em reais
//   drops: {id:number,x:number,y:number,value:number,t:number}[]   notas no chão, recolhidas automaticamente após 1 s; t = contador original de ticks
//   alert: number            0..1
//   evolved: Record<string,true>
//   cooldown: Record<AbilityId,number>   ticks restantes
//   lure: {x:number,y:number,t:number}|null
//   trailBonus: number  bônus permanente do Rastro; senseBonus: number bônus permanente de corrida em perseguição
//   trail: {x:number,y:number,t:number,radius:number}|null  armadilha que contagia um civil antes de expirar
//   frenzyTicks: number   ticks de Frenesi ativo (velocidade dos infectados ×1,5)
// Command ganha: {type:'collect',dropId} | {type:'evolve',id} | {type:'ability',id,x?,y?,actorId?}
//   AbilityId = 'isca'|'estouro'|'pane'|'rastro'. isca e rastro usam x,y; estouro usa actorId (um infectado); pane (Frenesi) não usa alvo.
//   Comando recusado (sem dinheiro, em recarga, requisito) emite {type:'denied', reason:'money'|'cooldown'|'requires'|'target'}.
// GameEvent ganha: 'drop' {x,y,value} | 'collected' {x,y,value} | 'evolved' {id} | 'ability' {id,x?,y?}
//   | 'trailHit' {x,y,actorId} | 'cured' {x,y,actorId,name} | 'alert' {level:25|50|75|100}. 'converted' e 'died' passam a levar name e actorId.
// src/sim/catalogo.js exporta, como dados:
//   EVOLUTIONS: {id,branch:'contagio'|'corpo'|'rua',name,text,cost,requires:string|null}[]
//   ABILITIES:  {id:AbilityId,name,text,cost,cooldownSeconds}[]
//   SPECIALS: {id:SpecialId,type:ZombieType,name,text,cost:number}[]
// Dose com special:true consome uma dose normal e tenta o recruta; dose sem flag nunca o recruta.
// Uma candidatura especial por vez, cura libera tentativa com outra dose.
// boss-arrival/boss-converted {bossId,actorId,x,y,levelId}; containment-arrival {actorId,route,x,y,levelId,vehicle}.
// Evento converted especial inclui specialId e civilType original (a categoria civil não depende do novo tipo de zumbi).
// SaveData atual: version 3, inclui specials e campaignGeneration (0 em saves antigos).
// Reset incrementa a geração: resultados de partidas antigas são recusados. Escritas do save
// usam o mesmo Web Lock por origem; sem Web Locks (ou abas com código antigo), melhor esforço. loadSave migra version 1 (samples -> money) e version 2 na mesma chave;
// applyResult recebe {status,stars,converted,money} e devolve {data, gained}
// (gained = prêmio do resultado + dinheiro que sobrou). UPGRADES mantém ids e formato.

// --- versão 0.6 ---
// ZombieType ganha 'blindado' (defensor derrubado). Defensores: 'vigia'|'choque'|'atirador', números em DEFENDER (config.js).
// GameState ganha stats: {guards,boss,abilities,evolutions,doses}, contadores que as missões leem;
//   fangs (Presa de aço) e dropBonus (Saque). Conversão de defensor não soma em converted.
// GameEvent ganha: 'guard-bitten' {actorId,x,y} | 'guard-converted' {actorId,guardType,x,y} | 'armor' {actorId,x,y}.
//   'shot' leva guardType; 'scream' leva reach.
// src/sim/missoes.js: missionStatus(state) acompanha; missionsDone(state) só devolve ids na vitória.
// src/levels/pesadelo.js: nightmareOf(level) deriva a versão difícil; recordId(level) é a chave em SaveData.best
//   ('feira' ou 'feira:pesadelo'). O save continua na versão 3: campos novos ausentes valem o padrão.
