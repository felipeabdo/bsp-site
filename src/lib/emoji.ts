/**
 * Emojis do seletor do chat, por categoria (com o nome em português, para
 * a busca). Uma só lista para a conversa completa e para a janelinha:
 * o mesmo seletor nos dois lugares.
 */
export const EMOJI_CATEGORIES: { label: string; emojis: { emoji: string; name: string }[] }[] = [
  {
    label: "Favoritos",
    emojis: [
      ["😀", "sorriso"], ["😂", "risada"], ["🥰", "apaixonado"], ["😍", "olhos de coração"],
      ["🤩", "estrela"], ["😎", "óculos de sol"], ["🥳", "festa"], ["😴", "sono"],
      ["🤔", "pensando"], ["👍", "positivo"], ["👏", "palmas"], ["🙏", "obrigado"],
      ["❤️", "coração"], ["🔥", "fogo"], ["🎉", "celebração"], ["✨", "brilho"],
    ].map(([emoji, name]) => ({ emoji, name })),
  },
  {
    label: "Música e bloco",
    emojis: [
      ["🥁", "tambor"], ["🎺", "trompete"], ["🎷", "saxofone"], ["🎸", "guitarra"],
      ["🎤", "microfone"], ["🎵", "nota musical"], ["🎶", "notas musicais"], ["🎼", "partitura"],
      ["💃", "dança"], ["🕺", "dançando"], ["🎭", "máscaras"], ["🎪", "circo"],
      ["🌞", "sol"], ["🌴", "palmeira"], ["🏖️", "praia"], ["🍻", "cerveja"],
    ].map(([emoji, name]) => ({ emoji, name })),
  },
  {
    label: "Gestos",
    emojis: [
      ["👋", "oi"], ["🤝", "aperto de mão"], ["✌️", "paz"], ["🤙", "aloha"],
      ["💪", "força"], ["🫶", "mãos de coração"], ["👀", "olhos"], ["🙌", "mãos para cima"],
      ["👌", "ok"], ["🤌", "pinça"], ["☝️", "apontando"], ["🫡", "saudação"],
    ].map(([emoji, name]) => ({ emoji, name })),
  },
  {
    label: "Sentimentos",
    emojis: [
      ["😊", "feliz"], ["😁", "sorrisão"], ["🤣", "gargalhada"], ["😅", "alívio"],
      ["😢", "triste"], ["😭", "choro"], ["😱", "susto"], ["🥹", "emocionado"],
      ["😤", "determinado"], ["🤯", "explodindo"], ["🥵", "calor"], ["🤠", "caubói"],
    ].map(([emoji, name]) => ({ emoji, name })),
  },
];
