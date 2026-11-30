# Déploiement de JapanApp (VM prod)

Déploiement en mode pull : GitHub Actions construit et publie les images, Watchtower les récupère sur la VM.

## 1. Architecture

```mermaid
flowchart LR
    Internet --> Livebox["Livebox (DMZ)"] --> UniFi["UniFi Cloud Gateway Max"] --> NPM["NPMplus 100.10.4.182<br/>SSL Let's Encrypt"]
    NPM --> FE["VM prod 100.10.4.178:8080<br/>nginx (frontend + SPA)"]
    FE -- "/api" --> BE["backend:8000<br/>(réseau Docker interne)"]
    BE --> SB[(Supabase)]
    GH["GitHub Actions (push master)"] --> GHCR[(GHCR)]
    WT["Watchtower (VM)"] -- "pull toutes les 5 min" --> GHCR
    WT -. "met à jour" .-> FE
    WT -. "met à jour" .-> BE
```

Images : `ghcr.io/mxnfrm14/japanapp/backend` et `ghcr.io/mxnfrm14/japanapp/frontend`, tags `latest` et `sha-<sha long>`.

## 2. Prérequis (une seule fois)

- Après le premier build, rendre les packages GHCR publics : GitHub, Packages, `backend` puis `frontend`, Package settings, Change visibility, Public.
- Protéger `master` : PR obligatoire et CI requise (Settings, Branches).

## 3. Installation sur la VM

Depuis ton poste (dossier `deploy/`) :

```bash
scp docker-compose.yml prod@100.10.4.178:/tmp/docker-compose.yml
```

Sur la VM :

```bash
sudo mkdir -p /opt/japanapp
sudo install -m 600 -o root -g root /tmp/docker-compose.yml /opt/japanapp/docker-compose.yml
sudo install -m 600 -o root -g root /dev/null /opt/japanapp/.env
sudo nano /opt/japanapp/.env        # remplir à partir de deploy/.env.example (voir .env.example)
cd /opt/japanapp
sudo docker compose config --quiet  # valide la config (aucune sortie = OK)
sudo docker compose pull
sudo docker compose up -d
sudo docker compose ps
curl -i http://100.10.4.178:8080/healthz
curl -i http://100.10.4.178:8080/api/health
```

Le contenu attendu de `.env` (noms de variables uniquement, avec commentaires) est dans [`deploy/.env.example`](.env.example).

Attention : Compose interpole les `$` dans `.env`. Un mot de passe ou un secret contenant `$` doit l'écrire `$$` (par exemple `pa$$word` pour `pa$word`).

On utilise `sudo docker` plutôt que le groupe `docker` : appartenir à ce groupe équivaut à être root sur l'hôte.

## 4. Pare-feu (seul NPMplus atteint le port 8080)

Docker publie les ports via DNAT et contourne la chaîne `INPUT` (et donc ufw/nftables classiques). Seule la chaîne `DOCKER-USER` est évaluée avant les règles Docker. Dans cette chaîne, le paquet est déjà DNATé : le port de destination est celui du conteneur (8080, identique ici) et l'adresse de destination est celle du conteneur.

Forme recommandée, qui se base sur le port d'origine (avant DNAT) et reste correcte si le mapping de port change :

```bash
sudo iptables -I DOCKER-USER -i ens18 -p tcp -m conntrack --ctorigdstport 8080 --ctdir ORIGINAL ! -s 100.10.4.182 -j DROP
```

Explications :
- `-i ens18` : ne concerne que le trafic entrant par l'interface LAN, donc le trafic inter-conteneurs (bridge) n'est pas touché.
- `--ctorigdstport 8080 --ctdir ORIGINAL` : cible les nouveaux paquets du sens aller destinés au port publié 8080. Les réponses (sens retour, sortant par `ens18`) ne sont pas concernées.
- `! -s 100.10.4.182 -j DROP` : tout ce qui ne vient pas de NPMplus est rejeté.

Forme simplifiée équivalente tant que port hôte = port conteneur : `sudo iptables -I DOCKER-USER -i ens18 -p tcp --dport 8080 ! -s 100.10.4.182 -j DROP`.

Vérifier que l'interface s'appelle bien `ens18` (`ip -br a`) et que la règle est active :

```bash
sudo iptables -L DOCKER-USER -n -v --line-numbers
```

Prérequis : la chaîne `DOCKER-USER` n'existe que si Docker utilise le backend pare-feu iptables. C'est le cas par défaut, y compris sur Debian 13 où `iptables` est `iptables-nft` : les règles ci-dessus fonctionnent telles quelles.

Si `/etc/docker/daemon.json` contient `"firewall-backend": "nftables"`, la chaîne `DOCKER-USER` n'existe pas et ces commandes échouent. Dans ce cas, soit revenir au backend iptables (retirer cette clé, puis `sudo systemctl restart docker`), soit écrire une table nft dédiée avec un hook `forward` (priorité inférieure à celle de Docker) qui rejette le trafic vers le port 8080 hors `100.10.4.182`.

Vérifier le backend en place et la présence de la chaîne :

```bash
grep -s firewall-backend /etc/docker/daemon.json   # vide = backend iptables (défaut)
sudo docker info | grep -i firewall                # selon la version de Docker
sudo iptables -S DOCKER-USER                       # doit lister la chaîne
```

### Persistance

Option A, `iptables-persistent` : le restore au boot peut passer avant Docker, ce qui échoue car `DOCKER-USER` n'existe pas encore. Préférer l'option B.

Option B, unité systemd lancée après Docker, `/etc/systemd/system/japanapp-firewall.service` :

```ini
[Unit]
Description=Restreint le port 8080 a NPMplus (DOCKER-USER)
After=docker.service
BindsTo=docker.service

[Service]
Type=oneshot
RemainAfterExit=yes
ExecStart=/bin/sh -c 'iptables -C DOCKER-USER -i ens18 -p tcp -m conntrack --ctorigdstport 8080 --ctdir ORIGINAL ! -s 100.10.4.182 -j DROP 2>/dev/null || iptables -I DOCKER-USER -i ens18 -p tcp -m conntrack --ctorigdstport 8080 --ctdir ORIGINAL ! -s 100.10.4.182 -j DROP'

[Install]
WantedBy=multi-user.target
```

```bash
sudo systemctl daemon-reload
sudo systemctl enable --now japanapp-firewall.service
```

Avec `BindsTo=docker.service`, un redémarrage de Docker (`systemctl restart docker`) arrête puis relance automatiquement cette unité, ce qui réapplique la règle sur la chaîne `DOCKER-USER` recréée. Vérifier ensuite avec `sudo iptables -L DOCKER-USER -n -v`.

### Test

- En LAN, depuis NPMplus : `curl -i http://100.10.4.178:8080/healthz` renvoie 200.
- Via le domaine : `curl -i https://sachi.maxence-fromentin.fr/healthz` renvoie 200.
- Depuis un autre poste du LAN : `curl -m 5 -i http://100.10.4.178:8080/healthz` doit expirer (timeout), sans réponse.

## 5. NPMplus

Proxy Host :
- Domain Names : `sachi.maxence-fromentin.fr`
- Scheme `http`, Forward Hostname/IP `100.10.4.178`, Forward Port `8080`
- Block Common Exploits : activé
- Websockets Support : non nécessaire
- Onglet SSL : certificat Let's Encrypt, Force SSL, HTTP/2, HSTS activés
- Onglet Advanced (Custom Nginx Configuration) :

```nginx
proxy_read_timeout 120s;
proxy_buffering off;
```

## 6. DNS

Chez ton registrar ou ton fournisseur DNS (là où est gérée la zone `maxence-fromentin.fr`), crée un enregistrement A `sachi` vers l'IP publique de la Livebox. Si cette IP est dynamique, prévoir du DynDNS (mise à jour automatique de l'enregistrement). Le certificat Let's Encrypt ne sera émis qu'une fois le DNS propagé et les ports 80/443 joignables.

## 7. Mises à jour

Push sur `master`, puis CI, puis build et publication des images, puis Watchtower met à jour les conteneurs en `latest` dans les 5 minutes.

```bash
sudo docker logs -f watchtower
```

## 8. Rollback

Les tags produits par `docker/metadata-action` (`type=sha,format=long`) sont de la forme `sha-<40 caractères hexadécimaux>` (préfixe `sha-` par défaut).

```bash
sudo nano /opt/japanapp/.env     # BACKEND_TAG=sha-<sha long>  (et/ou FRONTEND_TAG)
cd /opt/japanapp && sudo docker compose up -d
```

Watchtower ne met pas à jour un tag figé. Pour reprendre les mises à jour, remettre `latest` puis `sudo docker compose up -d`.

## 9. Dépannage

- Logs : `cd /opt/japanapp && sudo docker compose logs -f backend`
- `ValidationError` au démarrage du backend : variables manquantes ou vides dans `.env`. Compléter, puis `sudo docker compose up -d`.
- 502 sur `/api` : backend `unhealthy` ou arrêté. Voir `sudo docker compose ps` et les logs du backend.
- Erreurs de connexion Supabase / `Network is unreachable` : `DATABASE_URL` pointe sur la connexion directe `db.*.supabase.co` (IPv6 uniquement). Utiliser l'URL du pooler (session mode, IPv4).
- Le frontend ne démarre pas : il attend que le backend soit `healthy` (`depends_on`).

## 10. Sécurité

- Le socket Docker monté dans Watchtower donne un accès root à l'hôte : l'image Watchtower est épinglée par digest dans `docker-compose.yml` (`nickfedor/watchtower:<version>@sha256:<digest>`). Watchtower ne se met pas à jour lui-même. Pour changer de version : `sudo docker pull nickfedor/watchtower:<version>`, puis `sudo docker image inspect --format '{{index .RepoDigests 0}}' nickfedor/watchtower:<version>`, reporter `<version>@sha256:<digest>` dans le compose, puis `sudo docker compose up -d`.
- `.env` en mode 600, propriétaire root (lecture-écriture par root uniquement).
- `/api/docs` doit rester bloqué (vérifier : `curl -i https://sachi.maxence-fromentin.fr/api/docs` ne doit pas renvoyer la documentation).
- Seul NPMplus (`100.10.4.182`) atteint le port 8080 (règle `DOCKER-USER`). Le backend n'a aucun port publié.
- Conteneurs durcis : `cap_drop: ALL`, `no-new-privileges`, système de fichiers en lecture seule.
