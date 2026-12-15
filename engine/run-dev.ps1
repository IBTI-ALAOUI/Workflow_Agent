# Lance le moteur d'exécution en chargeant les variables du fichier .env de la racine du projet
# (le moteur ne lit pas ce fichier lui-même : il attend ses variables dans l'environnement).
# Usage (depuis engine/) :  .\run-dev.ps1
$envFile = Join-Path $PSScriptRoot "..\.env"
if (-not (Test-Path $envFile)) {
    Write-Error "Fichier .env introuvable : copiez .env.example en .env et remplissez-le."
    exit 1
}
Get-Content $envFile | ForEach-Object {
    # Lignes KEY=valeur (guillemets facultatifs) ; les commentaires et lignes vides sont ignorés
    if ($_ -match '^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*"?([^"]*)"?\s*$') {
        [Environment]::SetEnvironmentVariable($Matches[1], $Matches[2], "Process")
    }
}
# Le moteur envoie ses événements en direct (logs, statuts) à l'API. Ce script sert avec l'API Spring (port 3001) :
# on ignore donc un API_URL du .env qui viserait l'ancien backend FastAPI (port 8000).
# Pour une autre adresse, définissez SPRING_API_URL avant de lancer le script.
$env:API_URL = if ($env:SPRING_API_URL) { $env:SPRING_API_URL } else { "http://localhost:3001" }
Write-Host "Événements en direct envoyés à $($env:API_URL)"
Set-Location $PSScriptRoot
& npx tsx watch src/index.ts
