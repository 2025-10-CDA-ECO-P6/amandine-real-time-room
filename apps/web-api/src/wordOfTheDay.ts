// Mot du jour récupéré depuis l'API MediaWiki du Wiktionnaire français.
// Pas de liste locale : les mots viennent de la catégorie « Noms communs en français ».
// Le résultat est mis en cache pour la journée (UTC) : une seule requête par jour et par serveur.

const WIKI_API = "https://fr.wiktionary.org/w/api.php";
const CATEGORY = "Catégorie:Noms communs en français";
const USER_AGENT = "realtime-room/1.0";
const DAY_MS = 86_400_000;
const WORD_RE = /^[a-z]{5,8}$/;

let cache: { day: number; word: string } | null = null;

// Garde uniquement les titres qui ressemblent à un mot courant :
// minuscule initiale, lettres seulement (pas de noms propres, sigles, traits d'union), 5 à 8 lettres.
// Les accents sont retirés pour rester compatible avec la grille (A-Z).
export function toGameWord(title: string): string | null {
    if (title.length === 0 || title[0] !== title[0].toLowerCase()) return null;
    const plain = title.normalize("NFD").replace(/\p{Diacritic}/gu, "");
    return WORD_RE.test(plain) ? plain.toUpperCase() : null;
}

// Choisit un mot de façon déterministe pour un jour donné.
export function pickWord(titles: string[], day: number): string | null {
    const words = [...new Set(titles.map(toGameWord).filter((w): w is string => w !== null))];
    if (words.length === 0) return null;
    return words[day % words.length];
}

// Une lettre de départ par jour : la catégorie est triée par ordre alphabétique,
// on prend les entrées qui commencent par cette lettre.
function letterForAttempt(day: number, attempt: number): string {
    const code = "A".charCodeAt(0) + ((day + attempt) % 26);
    return String.fromCharCode(code);
}

async function fetchTitles(letter: string): Promise<string[]> {
    const next = String.fromCharCode(letter.charCodeAt(0) + 1);
    const params = new URLSearchParams({
        action: "query",
        list: "categorymembers",
        cmtitle: CATEGORY,
        cmnamespace: "0",
        cmlimit: "500",
        cmstartsortkeyprefix: letter,
        cmendsortkeyprefix: next,
        format: "json",
        formatversion: "2",
    });

    const res = await fetch(`${WIKI_API}?${params}`, {
        headers: { "User-Agent": USER_AGENT },
        signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) throw new Error(`Wiktionnaire : HTTP ${res.status}`);

    const data = (await res.json()) as { query?: { categorymembers?: { title: string }[] } };
    return (data.query?.categorymembers ?? []).map((m) => m.title);
}

export async function getWordOfTheDay(now: number = Date.now()): Promise<string> {
    const day = Math.floor(now / DAY_MS);
    if (cache?.day === day) return cache.word;

    for (let attempt = 0; attempt < 5; attempt++) {
        const titles = await fetchTitles(letterForAttempt(day, attempt));
        const word = pickWord(titles, day);
        if (word) {
            cache = { day, word };
            return word;
        }
    }
    throw new Error("Aucun mot du jour disponible");
}
