"""Side-effect free EF resolution and output identity rules."""

from __future__ import annotations
import ntpath
import re


def required_resolution(image_name, width, height):
    from deadline_nas_submission import dimensions

    width, height = int(width), int(height)
    if min(width, height) < 1 or max(width, height) > 65536:
        raise ValueError("Resolução original inválida ou indisponível.")
    if "fotomontagem" in image_name.casefold():
        return width, height
    # Never downscale a conventional original that already exceeds EF reference.
    return dimensions(width, height, max(5000, width, height))


def validate_output_identity(context, output):
    """Validate available identity, tolerating abbreviated descriptions, not foreign IDs.

    Legacy generic names remain allowed only when the image has no numbered name
    and the original output path proves the work. This is not a scene-content check.
    """
    work = str(context["nomenclatura"]).casefold()
    image = str(context["imagem_nome"])
    path = str(output or "").replace("/", "\\")
    name = ntpath.basename(path)
    if not name:
        raise ValueError("Nome da saída principal indisponível no snapshot aprovado.")
    drive, tail = ntpath.splitdrive(path)
    folders = [p for p in tail.split("\\") if p]
    if drive.casefold() == "m:" or drive.casefold().endswith("\\renders2"):
        if not folders or folders[0].casefold() != work:
            raise ValueError("Pasta da saída incompatível com a obra da imagem.")
    # Work codes appear at the beginning, optionally after the numbered image.
    identity = re.sub(r"(?i)[_-](?:R\d+|EF)$", "", ntpath.splitext(name)[0].rstrip("."))
    code = re.match(
        r"^\s*(?:\d+\s*[.\- _]\s*)?([A-Za-z0-9]+_[A-Za-z0-9]+)(?=[ .\-]|$)", identity
    )
    if code and code[1].casefold() != work:
        raise ValueError(
            "Nomenclatura da saída incompatível com a obra da imagem: " + code[1]
        )
    has_work = code is not None or work in [p.casefold() for p in path.split("\\")]
    if not has_work:
        raise ValueError("A saída não comprova a obra da imagem.")
    expected = re.match(r"^\s*(\d+)\s*[.\- _]", image)
    actual = re.match(r"^\s*(\d+)\s*[.\- _]", name)
    if expected and (not actual or int(expected[1]) != int(actual[1])):
        raise ValueError("Nomenclatura da saída incompatível com o número da imagem.")
    return True
