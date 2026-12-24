# Solte a Voz

Karaokê com qualquer música. Cole um link (Spotify, YouTube, Deezer, Apple Music, SoundCloud e outros), procure pelo nome ou envie um arquivo. O app tira a voz, acha a letra e pinta cada palavra na hora de cantar.

## Rodar

Precisa de Node 22+, pnpm, Python 3.10 a 3.13 e ffmpeg. Com placa NVIDIA fica bem mais rápido.

```sh
pnpm install
pnpm run setup   # só na primeira vez: instala o Python em worker/.venv e baixa os modelos
pnpm dev         # http://localhost:3000
```

## Como funciona

1. **Achar a música** (`worker/sources.py`). Spotify, Deezer e Apple Music têm o áudio protegido, então o link deles só diz qual é a música; o áudio vem da gravação mais parecida no YouTube, comparando nome, artista e duração. Os outros links são baixados direto com o yt-dlp.
2. **Tirar a voz** (`worker/separate.py`). Demucs, modelo `htdemucs_ft`.
3. **Achar a letra** (`src/lib/lyrics.ts`). Usa a que vier dentro do arquivo e procura em LRCLIB, letras.mus.br e Genius ao mesmo tempo.
4. **Encaixar a letra** (`worker/align.py`). Cada letra achada é comparada com a voz isolada. A que melhor bate com o que é cantado é a escolhida, e daí sai o tempo de cada palavra. Se nenhum site tiver a letra, o Whisper transcreve (na primeira vez ele baixa mais 1,6 GB).

`src/lib/queue.ts` coordena as etapas, uma música por vez. Tudo fica em `data/songs/`, uma pasta por música.

## No palco

O peso de cada palavra é a força da voz na gravação: fina e estreita onde o cantor canta baixo, larga e pesada onde ele solta a voz (`src/lib/voice.ts`). A cor vem da capa (`src/lib/cover-color.ts`).

| Tecla | O que faz |
| --- | --- |
| Espaço | toca e pausa |
| ← → | volta ou avança 5 segundos |
| F | tela cheia |

### Valendo nota

"Valendo nota" liga o microfone. A cada 40 ms o app mede o tom de quem canta e o da voz original (`src/lib/pitch.ts`) e compara os dois (`src/lib/judge.ts`). A palavra passa em branco e ganha cor quando sai no tom. No fim, a nota vai de 0 a 100.

- Qualquer oitava vale: cada um canta na altura da própria voz.
- O atraso do microfone e do fone é descoberto sozinho e não tira ponto.
- Falar, cantar outra música ou segurar uma nota só dá perto de 0. É preciso cantar pelo menos metade da música.
- O som do microfone é medido na hora e descartado. Nada é gravado nem enviado.

A nota é mais justa com fone de ouvido, porque o microfone não escuta a caixa de som. Com fone Bluetooth, escolha em "Ajustes" o microfone do computador: usar o do fone derruba a qualidade da música.

## No site

O app publicado na Vercel só canta. Separar a voz pede placa de vídeo, então as músicas continuam sendo preparadas no computador e são copiadas sozinhas para o Vercel Blob (`src/lib/publish.ts`) quando ficam prontas, mudam ou são apagadas. Se faltar internet, a cópia se completa na próxima vez que o app abrir.

No site não dá para adicionar, apagar nem trocar a letra. O atraso da letra fica guardado em cada aparelho.

- **Senha:** variável `SITE_PASSWORD` do projeto na Vercel. Depois de trocar, publique de novo; quem já tinha entrado precisa entrar outra vez.
- **Publicar uma versão nova do app:** `vercel deploy --prod`
- **Ligar outro computador:** `vercel link` e `vercel env pull .env.local`. Copie `data/songs` antes: o site passa a mostrar só as músicas que estão nesse computador.

## Se algo parar de funcionar

- **Downloads do YouTube falhando:** o YouTube muda com frequência. Rode `pnpm run setup` depois de trocar `yt-dlp[default]` pela versão mais nova em `worker/requirements.txt`.
- **"O som não saiu":** o computador não conseguiu tocar no fone ou na caixa em 10 segundos. Com fone Bluetooth isso acontece mesmo aparecendo como conectado: desconecte e conecte de novo, ou troque a saída de som no Windows, e clique em Cantar outra vez.
- **Voz guia:** em "Ajustes" há um volume para a música e outro para a voz original. Deixe a voz perto de 50% para cantar acompanhado sem ela cobrir a sua. O app lembra a escolha nas próximas músicas.
- **Letra errada:** abra "Ajustes" no palco para escolher outra fonte, corrigir o nome da música ou colar a letra.

Para uso pessoal: as músicas e as letras pertencem aos seus autores.
