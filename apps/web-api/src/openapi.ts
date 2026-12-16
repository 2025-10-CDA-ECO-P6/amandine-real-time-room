// Spécification OpenAPI 3.0 de l'API HTTP.
// Les événements Socket.IO ne font pas partie d'OpenAPI : ils sont décrits
// dans l'extension `x-socket-io` (voir plus bas) et affichés dans Swagger UI.

export const openApiSpec = {
  openapi: "3.0.3",
  info: {
    title: "Realtime Room API",
    version: "1.0.0",
    description: [
      "API du projet Realtime Room : mot du jour (HTTP) et chat temps réel (Socket.IO).",
      "",
      "Les événements Socket.IO sont listés dans l'extension `x-socket-io` de cette spécification.",
      "Ils sont accessibles sur le même serveur, sur le chemin Socket.IO par défaut (`/socket.io/`).",
    ].join("\n"),
  },
  servers: [{ url: "/", description: "Serveur courant" }],
  tags: [
    { name: "Santé", description: "Vérification de l'état du serveur" },
    { name: "Jeu", description: "Données du jeu de mots" },
  ],
  paths: {
    "/health": {
      get: {
        tags: ["Santé"],
        summary: "État du serveur",
        operationId: "getHealth",
        responses: {
          "200": {
            description: "Le serveur répond.",
            content: {
              "application/json": {
                schema: { $ref: "#/components/schemas/Health" },
              },
            },
          },
        },
      },
    },
    "/word-of-the-day": {
      get: {
        tags: ["Jeu"],
        summary: "Mot du jour",
        description:
          "Renvoie le mot du jour, tiré du Wiktionnaire français (noms communs de 5 à 8 lettres, sans accents). " +
          "Le résultat est mis en cache pour la journée (UTC) : une seule requête vers le Wiktionnaire par jour et par serveur.",
        operationId: "getWordOfTheDay",
        responses: {
          "200": {
            description: "Mot du jour en majuscules, sans accents.",
            content: {
              "application/json": {
                schema: { $ref: "#/components/schemas/WordOfTheDay" },
                example: { word: "MAISON" },
              },
            },
          },
          "429": {
            description: "Trop de requêtes (plus de 100 par minute et par IP).",
            content: {
              "application/json": {
                schema: { $ref: "#/components/schemas/Error" },
              },
            },
          },
          "503": {
            description: "Le Wiktionnaire est injoignable ou aucun mot exploitable n'a été trouvé.",
            content: {
              "application/json": {
                schema: { $ref: "#/components/schemas/Error" },
                example: { error: "Mot du jour indisponible, réessaie plus tard." },
              },
            },
          },
        },
      },
    },
  },
  components: {
    schemas: {
      Health: {
        type: "object",
        required: ["status"],
        properties: {
          status: { type: "string", example: "ok" },
        },
      },
      WordOfTheDay: {
        type: "object",
        required: ["word"],
        properties: {
          word: {
            type: "string",
            pattern: "^[A-Z]{5,8}$",
            description: "Mot du jour, 5 à 8 lettres majuscules sans accent.",
            example: "MAISON",
          },
        },
      },
      Error: {
        type: "object",
        required: ["error"],
        properties: {
          error: { type: "string", description: "Message d'erreur lisible." },
        },
      },
      SocketError: {
        type: "object",
        required: ["message"],
        properties: {
          message: { type: "string", description: "Message d'erreur lisible (en français)." },
        },
      },
      JoinRoomPayload: {
        type: "object",
        required: ["pseudo", "room"],
        properties: {
          pseudo: { type: "string", minLength: 1, maxLength: 20, description: "Pseudo (espaces en bord retirés)." },
          room: { type: "string", minLength: 1, maxLength: 30, description: "Nom de la room (espaces en bord retirés)." },
        },
      },
      Joined: {
        type: "object",
        required: ["room", "pseudo", "usersCount"],
        properties: {
          room: { type: "string" },
          pseudo: { type: "string" },
          usersCount: { type: "integer", minimum: 0, description: "Nombre de pseudos distincts dans la room." },
        },
      },
      UserJoined: {
        type: "object",
        required: ["pseudo", "usersCount"],
        properties: {
          pseudo: { type: "string" },
          usersCount: { type: "integer", minimum: 0 },
        },
      },
      UserLeft: {
        type: "object",
        required: ["pseudo", "usersCount"],
        properties: {
          pseudo: { type: "string" },
          usersCount: { type: "integer", minimum: 0 },
        },
      },
      SendMessagePayload: {
        type: "object",
        required: ["content"],
        properties: {
          content: { type: "string", minLength: 1, maxLength: 500, description: "Texte du message (espaces en bord retirés)." },
        },
      },
      NewMessage: {
        type: "object",
        required: ["pseudo", "content", "timestamp"],
        properties: {
          pseudo: { type: "string" },
          content: { type: "string" },
          timestamp: { type: "string", format: "date-time", description: "Date d'émission côté serveur (ISO 8601)." },
        },
      },
    },
  },
  "x-socket-io": {
    description:
      "Événements Socket.IO (v4). `direction` indique qui émet : `client` → `serveur`, `serveur` → `client`. " +
      "Les payloads sont validés côté serveur : tout payload invalide déclenche un événement `error`, sans fermer la connexion.",
    path: "/socket.io/",
    events: {
      "join-room": {
        direction: "client → serveur",
        description:
          "Rejoint une room avec un pseudo. Si le client était déjà dans une autre room, il la quitte d'abord " +
          "(un `user-left` est envoyé à l'ancienne room). Limite : 10 appels par minute et par connexion.",
        payload: { $ref: "#/components/schemas/JoinRoomPayload" },
        emits: [
          { event: "joined", direction: "serveur → client (émetteur)", payload: { $ref: "#/components/schemas/Joined" }, description: "Confirmation de l'entrée dans la room." },
          { event: "user-joined", direction: "serveur → autres membres de la room", payload: { $ref: "#/components/schemas/UserJoined" }, description: "Un nouveau membre est arrivé." },
          { event: "error", direction: "serveur → client (émetteur)", payload: { $ref: "#/components/schemas/SocketError" }, description: "Trop de tentatives ou payload invalide." },
        ],
      },
      "send-message": {
        direction: "client → serveur",
        description:
          "Envoie un message dans la room courante. Il faut avoir rejoint une room auparavant. " +
          "Limite : 20 messages par 10 secondes et par connexion.",
        payload: { $ref: "#/components/schemas/SendMessagePayload" },
        emits: [
          { event: "new-message", direction: "serveur → toute la room (émetteur inclus)", payload: { $ref: "#/components/schemas/NewMessage" }, description: "Diffusion du message." },
          { event: "error", direction: "serveur → client (émetteur)", payload: { $ref: "#/components/schemas/SocketError" }, description: "Room non rejointe, trop de messages ou message invalide." },
        ],
      },
      "user-left": {
        direction: "serveur → room",
        description:
          "Émis à la room quand un membre la quitte : changement de room ou déconnexion (`disconnect`).",
        payload: { $ref: "#/components/schemas/UserLeft" },
      },
    },
  },
} as const;
