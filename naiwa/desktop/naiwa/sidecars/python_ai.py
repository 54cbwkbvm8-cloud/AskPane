"""Frozen production entry point for the AI service."""
from ai_quiz_overlay.services.ai_service import main

if __name__ == "__main__":
    import sys
    if sys.argv[1:] == ["--manual-browser"]:
        from ai_quiz_overlay.services.browser_service import main as browser_main
        raise SystemExit(browser_main())
    if sys.argv[1:] == ["--voice"]:
        from ai_quiz_overlay.services.voice_service import main as voice_main
        raise SystemExit(voice_main())
    if len(sys.argv) >= 2 and sys.argv[1] == "--auth-server":
        from ai_quiz_overlay.services.auth_server import main as auth_main
        raise SystemExit(auth_main(sys.argv[2:]))
    raise SystemExit(main())
