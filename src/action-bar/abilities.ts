type Pair = [string, string]

const NECROMANCY: [string, string, string, Pair[]][] = [['Basic','#8f6fb8','#35204f',[['Basic Attack','BA'],['Touch of Death','TD'],['Soul Sap','Sa']]],['Enhanced','#4f9d97','#173b40',[['Finger of Death','FD'],['Blood Siphon','BS'],['Bloat','Bl'],['Soul Strike','St'],['Spectral Scythe','Sc'],['Volley of Souls','VS']]],['Ultimate','#d1973f','#5e3212',[['Death Skulls','DS'],['Living Death','LD']]],['Conjures','#6d86c2','#22305a',[['Conjure Skeleton Warrior','SW'],['Conjure Putrid Zombie','PZ'],['Conjure Vengeful Ghost','VG'],['Conjure Phantom Guardian','PG'],['Conjure Undead Army','UA']]],['Commands','#bf6a86','#54203a',[['Command Skeleton Warrior','SW'],['Command Putrid Zombie','PZ'],['Command Vengeful Ghost','VG'],['Command Phantom Guardian','PG']]],['Incantations','#8c9a63','#363f1d',[['Lesser Bone Shield','LB'],['Greater Bone Shield','GB'],['Threads of Fate','TF'],['Life Transfer','LT'],['Darkness','Da'],['Split Soul','SS'],['Invoke Death','ID'],['Invoke Lord of Bones','LoB'],['Invoke Arisen Flesh','AF'],['City of Um Teleport','Um'],['Ungael Teleport','Un']]]]

// Saved bars store an ability's index, so only ever add new entries at the very end of the last style.
const STYLES: [string, Pair[]][] = [
['Melee',[['Basic',"Basic Attack|Adaptive Strike|Rend|Fury|Greater Fury|Backhand|Punish|Barge|Greater Barge|Bladed Dive|Chaos Roar"],['Enhanced',"Assault|Hurricane|Flurry|Greater Flurry|Dismember|Slaughter|Massacre"],['Ultimate',"Overpower|Pulverise|Berserk|Meteor Strike"],['Utility',"Dive"]]],
['Ranged',[['Basic',"Basic Attack|Piercing Shot|Binding Shot|Galeshot|Ricochet|Greater Ricochet"],['Enhanced',"Snap Shot|Snipe|Bombardment|Rapid Fire|Corruption Shot|Shadow Tendrils|Imbue: Shadows"],['Ultimate',"Deadshot|Death's Swiftness|Greater Death's Swiftness"],['Utility',"Escape|Quiver ammo slot 1|Quiver ammo slot 2"]]],
['Magic',[['Basic',"Basic Attack|Sonic Wave|Greater Sonic Wave|Dragon Breath|Impact|Combust|Chain|Greater Chain|Concentrated Blast|Greater Concentrated Blast"],['Enhanced',"Wild Magic|Asphyxiate|Corruption Blast|Smoke Tendrils|Magma Tempest|Magma Tempest (Targeted)"],['Ultimate',"Omnipower|Sunshine|Greater Sunshine|Tsunami"],['Utility',"Surge|Runic Charge|Golden Touch|Sanguine Offering"]]],
['Defensive',[['Basic',"Freedom|Bash|Provoke|Anticipation|Divert|Resonance|Preparation"],['Threshold',"Revenge|Devotion|Reflect|Debilitate"],['Ultimate',"Immortality|Rejuvenate|Barricade|Natural Instinct"],['Utility',"Aggression|Cease|Unsullied"]]],
['Constitution',[['Basic',"Siphon|Tuska's Wrath|Sacrifice|Storm Shards"],['Threshold',"Shatter|Reprisal"],['Ultimate',"Guthix's Blessing|Onslaught|Ice Asylum"],['Special',"Weapon Special Attack|Essence of Finality"],['Utility',"Eat Food|Ingenuity of the Humans|Limitless|Incite|Demon Slayer|Dragon Slayer|Undead Slayer|Vampyre Slayer|Vital Drain|Slayer's Insight|Kuradal's Favour"]]]]

const TINT: Record<string, Pair> = { Melee: ['#b9604f', '#4c1a1c'], Ranged: ['#7f9a52', '#2c3d1b'], Magic: ['#5b8fc4', '#1c2f5c'], Defensive: ['#9a9087', '#39332f'], Constitution: ['#c2a04c', '#46340f'] }
const SIDES: Record<string, number> = { Basic: 3, Enhanced: 4, Threshold: 4, Ultimate: 5, Utility: 6, Special: 8 }

export type Ability = { index: number; name: string; label: string; short: string; file: string; light: string; dark: string; sides: number }
export type Group = { type: string; abilities: Ability[] }

/** Sparse: the first 12 indexes belonged to retired icons. */
export const abilities: (Ability | undefined)[] = Array.from({ length: 12 }, () => undefined)
export const styles: { name: string; groups: Group[] }[] = []

const initials = (name: string) => {
  const words = name.replace(/[^\w ]/g, '').split(' ')
  return words.length < 2 ? name.slice(0, 2) : words.map((w) => w[0].toUpperCase()).join('').slice(0, 3)
}
// Death's Swiftness is public/images/deaths-swiftness.png.
const slug = (label: string) => label.toLowerCase().replace(/'/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
const add = (style: string, name: string, short: string, [light, dark]: Pair, sides: number) => {
  const label = name === 'Basic Attack' ? `Basic Attack (${style})` : name
  const ability = { index: abilities.length, name, label, short, file: `${slug(label)}.png`, light, dark, sides }
  abilities.push(ability)
  return ability
}

styles.push({
  name: 'Necromancy',
  groups: NECROMANCY.map(([type, light, dark, list], n) => ({ type, abilities: list.map(([name, short]) => add('Necromancy', name, short, [light, dark], 3 + n)) })),
})
for (const [style, groups] of STYLES) {
  styles.push({ name: style, groups: groups.map(([type, names]) => ({ type, abilities: names.split('|').map((name) => add(style, name, initials(name), TINT[style], SIDES[type])) })) })
}

/** The picture that comes with the site for a saved id such as '*26'. */
export const pictureFor = (id: string) => `../images/${abilities[+id.slice(1)]?.file}`

const normalise = (text: string) =>
  text
    .toLowerCase()
    .replace('(targeted)', 'targeted')
    .replace(/slot ([12])/, (_, d) => (d === '1' ? 'slotone' : 'slottwo'))
    .replace(/^\d+px[-_ ]*/, '')
    .replace(/\(.*?\)|\bicon\b|\brs3\b|\bability\b/g, '')
    .replace(/[^a-z]/g, '')

// The four basic attacks share a name, so their files are matched by style.
const BASIC: Record<string, string[]> = { Necromancy: ['necromancy', 'necro'], Melee: ['melee', 'attack'], Ranged: ['ranged', 'range'], Magic: ['magic', 'mage'] }
const byFileName = new Map<string, number>()
for (const style of styles)
  for (const ability of style.groups.flatMap((g) => g.abilities)) {
    if (ability.name !== 'Basic Attack') byFileName.set(normalise(ability.name), ability.index)
    else for (const s of BASIC[style.name]) for (const key of [s, `${s}basicattack`, `basicattack${s}`, `${s}autoattack`, `${s}auto`, `${s}basic`]) byFileName.set(key, ability.index)
  }

/** The ability a file name refers to, or -1. */
export const abilityFor = (name: string) => byFileName.get(normalise(name)) ?? -1
