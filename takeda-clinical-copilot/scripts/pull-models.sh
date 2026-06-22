#!/usr/bin/env bash
# Pull required Ollama models for local RAG development.
# Run once after: docker-compose up -d

CHAT_MODEL="${1:-llama3.2}"
EMBED_MODEL="${2:-nomic-embed-text}"

echo ""
echo "=== Takeda Copilot — Pull Ollama Models ==="
echo "Embedding model : $EMBED_MODEL (768 dims)"
echo "Chat model      : $CHAT_MODEL"
echo ""

pull_model() {
  local model=$1
  local label=$2
  echo "Pulling $label model: $model ..."
  docker exec takeda-ollama ollama pull "$model" || {
    echo "ERROR: failed to pull $model. Is takeda-ollama running?"
    exit 1
  }
  echo "OK: $model"
}

pull_model "$EMBED_MODEL" "embedding"
pull_model "$CHAT_MODEL"  "chat"

echo ""
echo "Done. Verify with:"
echo "  docker exec takeda-ollama ollama list"
