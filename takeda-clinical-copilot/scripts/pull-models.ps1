param(
    [string]$Chat = "llama3.2",
    [string]$Embedding = "nomic-embed-text"
)

Write-Host ""
Write-Host "=== Takeda Copilot - Pull Ollama Models ===" -ForegroundColor Cyan
Write-Host ("Embedding model : " + $Embedding + " (768 dims)")
Write-Host ("Chat model      : " + $Chat)
Write-Host ""

function Pull-Model {
    param([string]$ModelName, [string]$Label)
    Write-Host ("Pulling " + $Label + " model: " + $ModelName + " ...") -ForegroundColor Yellow
    docker exec takeda-ollama ollama pull $ModelName
    if ($LASTEXITCODE -ne 0) {
        Write-Error ("Failed to pull " + $ModelName + ". Is takeda-ollama running?")
        exit 1
    }
    Write-Host ("OK: " + $ModelName) -ForegroundColor Green
    Write-Host ""
}

Pull-Model -ModelName $Embedding -Label "embedding"
Pull-Model -ModelName $Chat      -Label "chat"

Write-Host "Done. Verify with:" -ForegroundColor Cyan
Write-Host "  docker exec takeda-ollama ollama list"
Write-Host ""
Write-Host "Available chat models (swap via -Chat flag):" -ForegroundColor Cyan
Write-Host "  llama3.2       ~2 GB  fast, good for dev"
Write-Host "  llama3.1:8b    ~5 GB  better reasoning"
Write-Host "  mistral        ~4 GB  strong instruction following"
Write-Host "  gemma3:4b      ~3 GB  Google, very fast"
Write-Host "  phi4           ~9 GB  Microsoft, strong STEM"
Write-Host "  deepseek-r1:8b ~5 GB  chain-of-thought reasoning"
