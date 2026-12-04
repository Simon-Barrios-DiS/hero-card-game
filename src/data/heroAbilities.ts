/**
 * Qué carta tiene qué habilidad.
 *
 * Se indexa por ID de héroe, así que no hace falta migrar la base de datos ni
 * añadir un campo a `Hero`: el motor y la UI consultan `abilityOf(id)`.
 *
 * El roster es deliberadamente pequeño (17 cartas). Cada carta paga la
 * habilidad con stats: todas están por debajo de la mediana del catálogo.
 * Ver `balance/habilidades.md` para el diseño completo.
 */
import type { AbilityId } from '../game/abilities';

export const HERO_ABILITIES: Readonly<Record<number, AbilityId>> = {
  // Sabotaje · control (INT alto, resto bajo)
  558: 'sabotaje', // Riddler
  527: 'sabotaje', // Professor X
  401: 'sabotaje', // Leader
  463: 'sabotaje', // MODOK

  // Muro · defensa (RES alta, resto bajo)
  178: 'muro', // Claire Bennet
  475: 'muro', // Mr Immortal
  428: 'muro', // Man-Thing
  212: 'muro', // Deadman

  // Ráfaga · pico (VEL alta)
  419: 'rafaga', // Luna
  384: 'rafaga', // Kid Flash
  209: 'rafaga', // Dash

  // Líder · apoyo (INT o CBT con hueco)
  550: 'lider', // Red Skull
  30: 'lider', // Ant-Man
  196: 'lider', // Cyclops

  // Ancla · resistencia (equilibrado sin pico)
  542: 'ancla', // Raven
  357: 'ancla', // Jean-Luc Picard
  353: 'ancla', // James T. Kirk
};

export function abilityOf(heroId: number): AbilityId | null {
  return HERO_ABILITIES[heroId] ?? null;
}
