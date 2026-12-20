// Devanagari spellings for the Hindi view. The API sends Latin names; unknown ones pass through.
const HI = {
  Aarohi: 'आरोही', Anvi: 'अन्वी', Arnav: 'अर्णव', Atharv: 'अथर्व', Dhruv: 'ध्रुव', Ishani: 'ईशानी', Kabir: 'कबीर',
  Myra: 'मायरा', Navya: 'नव्या', Pihu: 'पीहू', Reyansh: 'रेयांश', Saanvi: 'सान्वी', Tara: 'तारा', Vihaan: 'विहान', Yuvan: 'युवान',
  Bahraich: 'बहराइच', Bathinda: 'बठिंडा', Churu: 'चूरू', Dehradun: 'देहरादून', Gaya: 'गया', Gorakhpur: 'गोरखपुर',
  Gwalior: 'ग्वालियर', Hisar: 'हिसार', Kullu: 'कुल्लू', Muzaffarpur: 'मुज़फ़्फ़रपुर', Purnia: 'पूर्णिया', Sitapur: 'सीतापुर',
  'Asha Kushwah': 'आशा कुशवाह', 'Geeta Kanwar': 'गीता कंवर', 'Harpreet Kaur': 'हरप्रीत कौर', 'Kamla Rawat': 'कमला रावत',
  'Kiran Kumari': 'किरण कुमारी', 'Lalita Devi': 'ललिता देवी', 'Meena Yadav': 'मीना यादव', 'Nirmala Thakur': 'निर्मला ठाकुर',
  'Pushpa Kumari': 'पुष्पा कुमारी', 'Rekha Verma': 'रेखा वर्मा', 'Savita Rani': 'सविता रानी', 'Sunita Devi': 'सुनीता देवी',
}
const hi = (s) => HI[s] || s

export const locBaby = (b, lang) =>
  lang === 'hi' && b ? { ...b, name: hi(b.name), district: hi(b.district), ashaName: hi(b.ashaName) } : b
export const locWord = (s, lang) => (lang === 'hi' ? hi(s) : s)
