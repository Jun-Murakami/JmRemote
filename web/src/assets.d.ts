// Image imports (Vite turns them into URLs). tsconfig has no Vite client types ("types": []).
declare module '*.png' {
  const src: string;
  export default src;
}
