#!/bin/zsh
set -eu
user="gui/$(id -u)"
folder="$HOME/Library/Application Support/AtlanteSync"
agents="$HOME/Library/LaunchAgents"
names=(it.atlante.iphone-sync)
if [[ ! -f "$folder/$names[1].plist" ]]; then
  echo 'Sincronizzazione non configurata su questo Mac.'
  exit 1
fi
if [[ -f "$folder/it.atlante.iphone-notify.plist" ]]; then
  names+=(it.atlante.iphone-notify)
fi
for name in "${names[@]}"; do
  if launchctl print "$user/$name" >/dev/null 2>&1; then
    echo "$name attivo"
  else
    echo "$name sospeso"
  fi
done
echo 'PAUSA sospende i servizi e il loro avvio al login. Le copie già inviate rimarranno cifrate sul sito.'
echo 'AVVIA riattiva i servizi installati e il loro avvio al login.'
read -r 'choice?Scrivi PAUSA o AVVIA, oppure premi Invio per uscire. '
case "$choice" in
  PAUSA)
    for name in "${names[@]}"; do
      plist="$agents/$name.plist"
      if [[ -f "$plist" ]] && ! cmp -s "$plist" "$folder/$name.plist"; then
        echo 'Configurazione modificata manualmente. Controlla il file di avvio.'
        exit 1
      fi
    done
    for name in "${names[@]}"; do
      plist="$agents/$name.plist"
      if launchctl print "$user/$name" >/dev/null 2>&1; then launchctl bootout "$user/$name"; fi
      if [[ -f "$plist" ]]; then mv "$plist" "$folder/$name.paused.plist"; fi
    done
    echo 'Servizi sospesi. Per riprenderli riapri questo comando.'
    ;;
  AVVIA)
    for name in "${names[@]}"; do
      plist="$agents/$name.plist"
      if [[ ! -f "$plist" ]]; then install -m 600 "$folder/$name.plist" "$plist"; fi
      if ! launchctl print "$user/$name" >/dev/null 2>&1; then launchctl bootstrap "$user" "$plist"; fi
    done
    echo 'Servizi attivi. Assicurati che Atlante sia aperto sul Mac.'
    ;;
esac
