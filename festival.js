// Festival wishes on the Home page. Lunar festival dates change yearly: add the new year's dates to MOVING.
(() => {
  const EVERY_YEAR = {
    '01-01': '🎉 Happy New Year!',
    '01-26': '🇮🇳 Happy Republic Day!',
    '04-14': '🌸 Puthandu Vazhthukkal! இனிய தமிழ்ப் புத்தாண்டு வாழ்த்துகள்!',
    '05-01': '🛠️ Happy May Day! உழைப்பாளர் தின வாழ்த்துகள்!',
    '08-15': '🇮🇳 Happy Independence Day!',
    '09-05': '📚 Happy Teachers’ Day!',
    '09-25': '💊 Happy World Pharmacists Day!',
    '10-02': '🕊️ Gandhi Jayanthi wishes!',
    '12-25': '🎄 Merry Christmas!'
  };
  const MOVING = {
    '2027-01-15': '🌾 Happy Pongal! இனிய பொங்கல் நல்வாழ்த்துகள்!',
    '2027-01-16': '📜 Thiruvalluvar Day wishes! திருவள்ளுவர் தின வாழ்த்துகள்!',
    '2027-01-17': '🚜 Uzhavar Thirunal wishes! உழவர் திருநாள் வாழ்த்துகள்!',
    '2027-01-22': '🙏 Thai Poosam wishes!',
    '2027-03-10': '🌙 Eid Mubarak!',
    '2027-03-26': '✝️ Good Friday: a day of prayer and peace.',
    '2027-05-17': '🌙 Bakrid wishes!',
    '2027-08-25': '🦚 Krishna Jayanthi wishes!',
    '2027-09-04': '🐘 Vinayagar Chathurthi wishes!',
    '2027-10-08': '🪔 Ayutha Pooja wishes! ஆயுத பூஜை வாழ்த்துகள்!',
    '2027-10-09': '✨ Vijaya Dasami wishes!',
    '2027-10-28': '🎆 Happy Deepavali! இனிய தீபாவளி நல்வாழ்த்துகள்!'
  };
  const two = n => String(n).padStart(2, '0');
  function show() {
    const bar = document.querySelector('.newsbar');
    if (!bar || document.getElementById('festival')) return;
    // To preview a day, add ?day=2027-01-15 to the app link
    const d = new Date();
    const day = new URLSearchParams(location.search).get('day') || `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
    const wish = MOVING[day] || EVERY_YEAR[day.slice(5)];
    if (!wish) return;
    const card = document.createElement('div');
    card.id = 'festival';
    card.style.cssText = 'margin:0 1rem 1rem;padding:1.2rem;border-radius:16px;background:#fff4d6;color:#14213d;font-weight:700;text-align:center';
    card.textContent = wish;
    bar.after(card);
  }
  new MutationObserver(show).observe(document.getElementById('app'), { childList: true, subtree: true });
})();
