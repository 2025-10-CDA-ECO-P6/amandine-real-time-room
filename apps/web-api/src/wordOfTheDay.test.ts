import { describe, it, expect, vi, afterEach } from 'vitest'
import { getWordOfTheDay, pickWord, toGameWord } from './wordOfTheDay'

const DAY = 86_400_000

afterEach(() => {
    vi.unstubAllGlobals()
})

describe('toGameWord', () => {
    it('garde un mot courant en minuscules et le met en majuscules', () => {
        expect(toGameWord('chablis')).toBe('CHABLIS')
    })

    it('retire les accents', () => {
        expect(toGameWord('châble')).toBe('CHABLE')
    })

    it('rejette les noms propres', () => {
        expect(toGameWord('Chabert')).toBeNull()
    })

    it('rejette les mots avec trait d\'union ou chiffres', () => {
        expect(toGameWord('cha-cha')).toBeNull()
        expect(toGameWord('1-DDOL')).toBeNull()
    })

    it('rejette les mots trop courts ou trop longs', () => {
        expect(toGameWord('chat')).toBeNull()
        expect(toGameWord('chabanisation')).toBeNull()
    })
})

describe('pickWord', () => {
    it('retourne toujours le même mot pour le même jour', () => {
        const titles = ['chablis', 'chabot', 'chablon']
        expect(pickWord(titles, 42)).toBe(pickWord(titles, 42))
    })

    it('ignore les titres non valides', () => {
        expect(pickWord(['Chabert', 'cha-cha', 'chablis'], 0)).toBe('CHABLIS')
    })

    it('retourne null si aucun titre n\'est valide', () => {
        expect(pickWord(['Chabert', 'chat'], 0)).toBeNull()
    })
})

describe('getWordOfTheDay', () => {
    it('interroge le Wiktionnaire et retourne un mot valide', async () => {
        const fetchMock = vi.fn().mockResolvedValue({
            ok: true,
            json: () => Promise.resolve({
                query: { categorymembers: [{ title: 'Chabert' }, { title: 'chablis' }] },
            }),
        })
        vi.stubGlobal('fetch', fetchMock)

        const word = await getWordOfTheDay(1000 * DAY)

        expect(word).toBe('CHABLIS')
        expect(String(fetchMock.mock.calls[0][0])).toContain('fr.wiktionary.org')
    })

    it('lève une erreur si le Wiktionnaire répond en erreur', async () => {
        vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, status: 500 }))

        await expect(getWordOfTheDay(2000 * DAY)).rejects.toThrow('HTTP 500')
    })
})
