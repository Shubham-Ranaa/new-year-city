export const CONTENT = Object.freeze({
  title: 'Our New Year Island',
  tagline: 'A little island. A lifetime of us.',
  girlfriend: 'Shubhiii',
  sender: 'shubham',
  welcome: 'Hi Shubhiii, ye tumhare liye hai.',
  nightLabel: '31 DECEMBER · ONE LITTLE WORLD FOR TWO',
  finalMessage: 'Happy New Year, Shubhiii',
  loveMessage: 'I love you',
});

export const SPOTS = Object.freeze({
  tower: { x: 0, z: -7, label: 'Clocktower Square', prompt: 'Preview midnight', action: 'clock' },
  dance: { x: 15, z: 6, label: 'Our Dance Spot', prompt: 'Dance together', action: 'dance' },
  boat: { x: 4.3, z: 100, label: 'The Little Harbour', prompt: 'Board our boat', action: 'boat' },
  bench: { x: -14, z: 86, label: 'The Sunset Bench', prompt: 'Sit & read our letter', action: 'bench' },
  balloon: { x: -34, z: 16, label: 'Up, Up & Away', prompt: 'Board our balloon', action: 'balloon' },
  bike: { x: 0, z: 46, label: 'The Little Bicycle', prompt: 'Ride our bicycle', action: 'bike', radius: 4.6 },
});

export const COPY = {
  hi: {
    explore: 'Chalo, thoda saath ghoomte hain.',
    guide: 'Paas jaakar E dabao, ya action button chuno.',
    nearby: 'Sirf tum, main aur ye shaam.',
    camera: 'Is pal ko hamesha ke liye rakh lo.',
    home: 'Apna chhota sa island',
    leave: 'Wapas ghoomne chalein?',
  },
  en: {
    explore: "Let's wander, together.",
    guide: 'Come close and press E, or choose an action.',
    nearby: 'Just you, me and this evening.',
    camera: 'Keep this little moment forever.',
    home: 'Our own little island',
    leave: 'Shall we wander again?',
  },
};

export const PLACEHOLDER_PHOTOS = Array.from({ length: 9 }, (_, index) => ({
  src: `./photos/memory-${String(index + 1).padStart(2, '0')}.webp`,
  placeholder: true,
  alt: `A place for our memory ${index + 1}`,
}));
