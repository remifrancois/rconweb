import { Map as MapIcon } from "lucide-react";
import type { GameId } from "@rcon/shared";
import { mapImage } from "@/lib/maps";
import { cn } from "@/lib/utils";

/**
 * Map preview. Black and white until hovered (hover the parent with the `group` class).
 * Falls back to a neutral tile with the map icon when no picture exists.
 */
export function MapImage({ game, map, className }: { game: GameId; map: string | undefined | null; className?: string }) {
  const src = mapImage(game, map);
  return (
    <div className={cn("overflow-hidden bg-muted", className)}>
      {src ? (
        <img
          src={src}
          alt={map ?? ""}
          loading="lazy"
          className={cn(
            "size-full grayscale transition duration-300 group-hover:scale-105 group-hover:grayscale-0",
            // CS2 pictures are square emblems, the others are screenshots.
            game === "cs2" ? "object-contain p-3" : "object-cover",
          )}
        />
      ) : (
        <div className="flex size-full items-center justify-center text-muted-foreground/50">
          <MapIcon className="size-6" />
        </div>
      )}
    </div>
  );
}
