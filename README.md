# OBR Suivi — plateforme de suivi des déclarations fiscales

Application de gestion des clients, des déclarations fiscales et des échéances d'un cabinet comptable burundais. Elle remplace l'ancien fichier HTML autonome (`legacy/index.original.html`) par une application web complète :

- tableau de bord consolidé ;
- portefeuille clients et fiche client détaillée ;
- déclarations filtrables, changement de statut et ajout manuel ;
- calendrier fiscal mensuel ;
- rapports et exports CSV ;
- référentiel des règles fiscales et des sources officielles ;
- paramètres du cabinet, génération d'échéancier et journal d'activité ;
- authentification, sessions serveur, CSRF, limitation de débit et en-têtes de sécurité.

L'interface reste en français afin de rester cohérente avec les données historiques et le contexte métier.

## Sommaire

1. [Stack technique](#stack-technique)
2. [Prérequis](#prérequis)
3. [Installation](#installation)
4. [Configuration](#configuration)
5. [Base de données](#base-de-données)
6. [Lancement](#lancement)
7. [Tests](#tests)
8. [Architecture](#architecture)
9. [API](#api)
10. [Sécurité](#sécurité)
11. [Règles fiscales et hypothèses](#règles-fiscales-et-hypothèses)
12. [Déploiement](#déploiement)
13. [Scripts disponibles](#scripts-disponibles)

## Stack technique

- **Frontend** : HTML, CSS et JavaScript natifs (ES modules), sans framework ni TypeScript.
- **Backend** : Node.js, Express, ESM.
- **Base de données** : MySQL 8 ou MariaDB 10.6+, via Sequelize.
- **Sessions** : stockage serveur en base, cookie signé `HttpOnly`, jeton CSRF par session.
- **Mots de passe** : `bcryptjs`.
- **Tests** : `node:test`, `supertest`.

## Prérequis

- Node.js **20.19+** (testé avec Node 22).
- MySQL 8 ou MariaDB 10.6+.
- Un utilisateur de base de données disposant des droits de création/suppression sur la base applicative et sur la base de test.

## Installation

```bash
git clone <votre-depot> obr-suivi
cd obr-suivi
npm install
cp .env.example .env
```

Renseignez ensuite `.env` (voir [Configuration](#configuration)), créez la base, appliquez les migrations et chargez les données initiales :

```bash
npm run db:create
npm run db:migrate
npm run db:seed
```

## Configuration

L'application charge les fichiers d'environnement dans cet ordre :

1. `.env.<NODE_ENV>` ;
2. `.env` en complément pour les variables manquantes.

`NODE_ENV` doit être positionné dans l'environnement du processus (`development` par défaut, `test` pour les tests, `production` en production). Un fichier `.env.development` est donc prioritaire sur `.env`, ce qui permet de garder un `.env` de déploiement tout en travaillant localement.

### Variables

| Variable | Défaut | Description |
| --- | --- | --- |
| `NODE_ENV` | `development` | Environnement d'exécution. |
| `PORT` | `3000` | Port HTTP. |
| `TRUST_PROXY` | `0` | Nombre de proxys de confiance devant Express. |
| `DB_HOST` | `127.0.0.1` | Hôte MySQL/MariaDB. |
| `DB_PORT` | `3306` | Port MySQL/MariaDB. |
| `DB_NAME` | `obr_tracking` | Base applicative. |
| `DB_NAME_TEST` | `${DB_NAME}_test` | Base utilisée par Sequelize CLI et les tests d'intégration. |
| `DB_USER` | `obr_app` | Utilisateur de base de données. |
| `DB_PASSWORD` | — | Mot de passe de base de données. |
| `DB_LOGGING` | `false` | Journalise les requêtes SQL. |
| `DB_SSL` | `false` | Active TLS vers la base. |
| `SESSION_COOKIE_NAME` | `obr_sid` | Nom du cookie de session. |
| `SESSION_TTL_HOURS` | `12` | Durée de vie d'une session. |
| `COOKIE_SECRET` | — | Secret de signature des cookies (obligatoire). |
| `ADMIN_NAME` | `Administrateur` | Nom du compte admin initial. |
| `ADMIN_EMAIL` | `admin@cabinet.local` | E-mail du compte admin initial. |
| `ADMIN_PASSWORD` | — | Mot de passe du compte admin initial. |

Générez un secret robuste :

```bash
node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"
```

`ADMIN_*` n'est utilisé que par le seeder. En production, changez le mot de passe après la première connexion.

## Base de données

Le schéma est versionné par des migrations Sequelize (ESM) dans `src/migrations/` :

| Table | Rôle |
| --- | --- |
| `users` | Comptes administrateur et comptable. |
| `sessions` | Sessions serveur, jetons CSRF et métadonnées de connexion. |
| `tax_types` | Catalogue fiscal (12 taxes). |
| `clients` | Contribuables suivis. |
| `client_taxes` | Affectation des taxes à chaque client. |
| `tax_deadline_rules` | Échéances générées et persistées pour audit. |
| `declarations` | Déclarations attendues, statut et dates de déclaration/paiement. |
| `activity_logs` | Journal des actions d'authentification et de gestion. |
| `app_settings` | Paramètres du cabinet, dont le début du suivi. |

Commandes utiles :

```bash
npm run db:migrate        # applique les migrations
npm run db:migrate:undo   # annule la dernière migration
npm run db:seed           # charge admin, taxes, clients, affectations et déclarations
npm run db:reset          # remet le schéma et les données à zéro
```

Les seeders sont idempotents : ils ne recréent pas les enregistrements déjà présents.

### Base de test

Les tests d'intégration utilisent une base séparée afin de ne jamais toucher aux données de développement ou de production. Créez-la et donnez les droits à l'utilisateur applicatif :

```sql
CREATE DATABASE obr_tracking_test CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
GRANT ALL PRIVILEGES ON obr_tracking_test.* TO 'obr_app'@'127.0.0.1';
FLUSH PRIVILEGES;
```

Puis :

```bash
cp .env.test.example .env.test   # adaptez les identifiants
npm run test:db:setup            # migrations + seeders sur la base de test
```

## Lancement

```bash
npm run dev     # rechargement automatique
npm start       # exécution simple
```

Ouvrez `http://localhost:3000`. La page de connexion est servie depuis `public/index.html`.

En développement local avec l'instance MariaDB du dépôt (port `3307`), créez un `.env.development` :

```dotenv
NODE_ENV=development
PORT=3000
DB_HOST=127.0.0.1
DB_PORT=3307
DB_NAME=obr_tracking
DB_USER=obr_app
DB_PASSWORD=obr_local_password
COOKIE_SECRET=<secret-local>
ADMIN_NAME=Administrateur
ADMIN_EMAIL=admin@cabinet.local
ADMIN_PASSWORD=<mot-de-passe-local>
```

## Tests

```bash
npm run test:unit          # règles d'échéance, calendrier, années bissextiles
npm run test:integration   # API, sessions, CSRF, CRUD, exports, paramètres
npm test                   # suite complète (base de test requise)
```

La suite d'intégration couvre notamment :

- refus des API protégées sans session ;
- protection serveur des pages HTML ;
- en-têtes de sécurité et absence de cache ;
- exigence du jeton CSRF sur les mutations ;
- tableau de bord, calendrier, référentiel fiscal ;
- création/modification/suspension d'un client ;
- création manuelle d'une déclaration, changements de statut et cohérence des dates ;
- exports CSV ;
- rapports, paramètres et déconnexion.

Les tests créent leurs propres données puis les suppriment. Ils supposent que la base de test a été migrée et seedée.

## Architecture

```text
server.js                 point d'entrée HTTP et arrêt propre
src/
  app.js                  composition Express, sécurité, pages, erreurs
  config/                 environnement et connexion Sequelize
  domain/                 catalogue fiscal, statuts, clients historiques
  models/                 modèles Sequelize orientés classes
  migrations/             schéma versionné
  seeders/                données initiales reproductibles
  services/               logique métier et requêtes agrégées
  controllers/            adaptation HTTP
  validators/             validation express-validator
  middlewares/            session, auth, CSRF, erreurs, rate limiting
  routes/                 routes REST
  utils/                  dates, pagination, CSV, réponses
public/
  index.html              connexion
  pages/                  coquilles HTML des modules
  js/pages/               logique de chaque module
  js/components/          composants réutilisables (dialog, icônes)
  js/                     API client, routeur, mise en page, formatage, UI
  css/app.css             design system et responsive
legacy/                   ancienne application conservée pour référence
tests/                    tests unitaires et d'intégration
```

### Décisions structurantes

- **Source unique des échéances** : `TaxScheduleService` produit toutes les périodes. Le seeder, l'API Paramètres et les tests consomment le même service ; aucune date n'est envoyée par le navigateur.
- **Séparation déclaration / paiement** : une déclaration peut être `à faire`, `déclarée` ou `déclarée et payée`. `declaredAt` et `paidAt` sont indépendants.
- **Historique protégé** : les clés étrangères financières utilisent `RESTRICT`. Un client ou une déclaration liée à l'historique ne peut pas être supprimé silencieusement.
- **Surveillance à partir du 1er novembre 2026** : les tableaux de bord, le calendrier et les listes filtrent à partir de cette date, tout en conservant les enregistrements historiques.
- **Clients suspendus** : AXESS SYSTEM est suspendu et n'a ni taxe ni déclaration affectée. Les clients suspendus restent visibles mais sortent des compteurs actifs.
- **Taxes non planifiées** : `IF` n'a pas d'échéance annuelle confirmée. Il est marqué « à vérifier » et exclu du calendrier et des compteurs d'échéances.
- **Frontend sans framework** : une coquille et une navigation injectées par `layout.js`, des modules ES par page, un client API centralisé et un système de composants CSS/JS commun.
- **Sessions serveur** : le cookie ne contient qu'un jeton aléatoire signé et haché en base. Le jeton CSRF est lié à la session et vérifié sur toutes les mutations.
- **Réponses API homogènes** : succès `{ success: true, data, meta }`, erreur `{ success: false, error: { code, message, details } }`.

## API

Toutes les routes `/api` sont protégées par session, sauf `GET /api/health`, `GET /api/auth/session` et `POST /api/auth/login`. Les mutations exigent l'en-tête `X-CSRF-Token` fourni par `/api/auth/session` ou la connexion.

### Authentification

| Méthode | Route | Description |
| --- | --- | --- |
| `GET` | `/api/health` | Vérifie la disponibilité de la base. |
| `GET` | `/api/auth/session` | Session courante et jeton CSRF. |
| `POST` | `/api/auth/login` | Connexion. |
| `POST` | `/api/auth/logout` | Déconnexion. |
| `POST` | `/api/auth/password` | Changement de mot de passe (invalide les autres sessions). |

### Clients

| Méthode | Route | Description |
| --- | --- | --- |
| `GET` | `/api/clients` | Liste paginée ; filtres `q`, `status`, `taxCode`, `page`, `limit`. |
| `POST` | `/api/clients` | Création d'un client et affectation des taxes. |
| `GET` | `/api/clients/:id` | Fiche, statistiques et déclarations. |
| `PATCH` | `/api/clients/:id` | Modification. |
| `PATCH` | `/api/clients/:id/status` | Activation/suspension. |

### Déclarations

| Méthode | Route | Description |
| --- | --- | --- |
| `GET` | `/api/declarations` | Liste paginée ; filtres `q`, `clientId`, `taxTypeId`, `status`, `periodYear`, `dueFrom`, `dueTo`, `scope`, `sort`. |
| `POST` | `/api/declarations` | Ajout manuel d'une période. |
| `GET` | `/api/declarations/:id` | Détail. |
| `PATCH` | `/api/declarations/:id` | Notes et dates. |
| `PATCH` | `/api/declarations/:id/status` | Transition de statut. |
| `GET` | `/api/declarations/available-periods` | Périodes disponibles pour un client et une taxe. |
| `GET` | `/api/declarations/export` | Export CSV de la liste filtrée. |

### Pilotage

| Méthode | Route | Description |
| --- | --- | --- |
| `GET` | `/api/dashboard` | Compteurs, prochaines échéances et activité récente. |
| `GET` | `/api/calendar` | Calendrier ; filtres `from`, `to`, `includePaid`, `taxCode`, `clientId`. |
| `GET` | `/api/reports/summary` | Agrégats annuels par taxe, mois et client. |
| `GET` | `/api/reports/export/:type` | Export CSV (`clients`, `by-tax`, `outstanding`, `overdue`, `completed`). |
| `GET` | `/api/tax-rules` | Règles fiscales, sources et vérifications requises. |
| `GET` | `/api/tax-types` | Catalogue des taxes. |
| `GET` | `/api/settings` | Paramètres, profil, session et années disponibles. |
| `PATCH` | `/api/settings` | Mise à jour du profil ou du début du suivi (admin). |
| `POST` | `/api/settings/schedule` | Génération idempotente de l'échéancier d'une année (admin). |
| `GET` | `/api/settings/activity` | Journal d'activité (admin). |

## Sécurité

- Cookie de session `HttpOnly`, `SameSite=Lax`, signé, `Secure` en production.
- Jeton de session aléatoire stocké haché (`SHA-256`) en base ; rotation à la connexion.
- CSRF obligatoire sur toutes les mutations, comparaison en temps constant.
- Mots de passe hachés avec `bcryptjs` (12 tours).
- Limitation de débit globale, renforcée sur la connexion et le changement de mot de passe.
- Helmet avec CSP stricte, `frame-ancestors 'none'`, `no-referrer`, HSTS en production.
- `Cache-Control: no-store` et `X-Robots-Tag: noindex` sur les réponses.
- Validation systématique des entrées avec `express-validator`.
- Pages `/pages` protégées côté serveur, en plus de la protection des API.
- Journal d'activité pour les connexions, changements de mot de passe et opérations métier.

## Règles fiscales et hypothèses

Le catalogue reprend les 12 taxes de l'application d'origine :

- **Mensuelles au 15 du mois suivant** : TVA, IRE, taxe de consommation hébergement (TCH).
- **Trimestrielles IRPFT** : 15 avril, 15 juillet, 15 octobre et 15 janvier.
- **Annuelles au 31 mars** : IRS, IRPP, IRL et IM.
- **Acomptes provisionnels** (AIRS, AIRPP, AIL) : 30 juin, 30 septembre et 31 décembre. En 2026, le 2e acompte est prorogé au **10 octobre** conformément au communiqué OBR.
- **IF (impôt foncier)** : aucune échéance annuelle confirmée dans les sources consultées ; la taxe est marquée « à vérifier » et reste hors échéancier.

Points explicitement conservés comme incertains :

- IRPFT T4 au 15 janvier : hypothèse à confirmer dans la loi.
- IM au 31 mars : hypothèse.
- IRL : une FAQ OBR mentionne le 30 mars ; la date du 31 mars est marquée « à vérifier ».
- Une échéance tombant un jour non ouvrable n'est pas décalée automatiquement.
- L'OBR peut proroger une date par communiqué ; vérifiez la page des communiqués avant chaque échéance.

Les sources officielles et les notes sont exposées dans l'écran **Règles fiscales** et dans `src/domain/taxCatalog.js`.

## Déploiement

1. Provisionner MySQL/MariaDB et un utilisateur dédié.
2. Définir `NODE_ENV=production`, `COOKIE_SECRET`, les identifiants de base et `TRUST_PROXY` dans l'environnement du processus.
3. Exécuter `npm ci --omit=dev`, puis `npm run db:migrate` et `npm run db:seed`.
4. Démarrer avec `npm start` derrière un reverse proxy HTTPS.
5. Vérifier `GET /api/health`, puis changer le mot de passe administrateur initial.

En production, le cookie est `Secure` : l'application doit être servie en HTTPS. Les fichiers `.env*` et `node_modules/` ne sont pas versionnés.

## Scripts disponibles

| Script | Description |
| --- | --- |
| `npm start` | Démarre le serveur. |
| `npm run dev` | Démarre avec rechargement automatique. |
| `npm run db:create` | Crée la base applicative. |
| `npm run db:migrate` | Applique les migrations. |
| `npm run db:migrate:undo` | Annule la dernière migration. |
| `npm run db:seed` | Charge les données initiales. |
| `npm run db:seed:undo` | Annule les seeders. |
| `npm run db:reset` | Réinitialise schéma et données. |
| `npm run test:unit` | Tests unitaires de planification. |
| `npm run test:integration` | Tests d'intégration API. |
| `npm run test:db:setup` | Prépare la base de test. |
| `npm test` | Suite complète. |
