type Edition = {title:string; isbn:string; author:string; publisher:string};

// A boxed set may print one ISBN on every volume. Keep volume numbers and subtitles.
export const volumeTitle=(value:string)=>value.normalize("NFKC").toLowerCase().replace(/[\s·・•《》]/gu,"") || value;
export const editionIsbn=(value:string)=>value.normalize("NFKC").toLowerCase().replace(/[\s\p{P}]/gu,"");

export function sameVolume(input:Edition, other:Edition){
 const title=volumeTitle(input.title);
 if(title!==volumeTitle(other.title))return false;
 const isbn=editionIsbn(input.isbn);
 if(isbn)return isbn===editionIsbn(other.isbn);
 return input.author===other.author && input.publisher===other.publisher;
}
