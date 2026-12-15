# Lance l'API Spring Boot en chargeant les variables du fichier .env de la racine du projet.
# Usage (depuis backend-spring/) :  .\run-dev.ps1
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
Set-Location $PSScriptRoot   # Maven doit s'exécuter dans le dossier du pom.xml, d'où que le script soit lancé
& "$PSScriptRoot\mvnw.cmd" spring-boot:run
