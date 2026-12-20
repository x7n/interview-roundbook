declare module "virtual:employer-names" {
  export const ranked: { name: string; aliases: string[] }[];
  const names: string[];
  export default names;
}
