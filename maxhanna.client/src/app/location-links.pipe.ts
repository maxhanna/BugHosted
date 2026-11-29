import { Pipe, PipeTransform } from "@angular/core";
import { DomSanitizer, SafeHtml } from "@angular/platform-browser";
import { escapeHtmlText, linkPlaceMentionsInText } from "./globe/place-mentions";

/**
 * Renders a short line of text with the places it names turned into links that
 * open the globe centred on them. The text is escaped before any link markup is
 * added, so the result is safe to bind with `[innerHtml]`.
 */
@Pipe({
  name: "locationLinks",
  standalone: false,
})
export class LocationLinksPipe implements PipeTransform {
  constructor(private sanitizer: DomSanitizer) { }

  transform(value: string | null | undefined): SafeHtml {
    const text = escapeHtmlText(`${value ?? ""}`);
    return this.sanitizer.bypassSecurityTrustHtml(linkPlaceMentionsInText(text));
  }
}
