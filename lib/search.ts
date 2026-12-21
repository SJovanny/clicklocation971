// Les caractères qui ont un sens dans un filtre Supabase sont retirés de la recherche.
export const searchTerm = (value: string) => value.replace(/[,()*%\\:"]/g, " ").trim().slice(0, 60);
