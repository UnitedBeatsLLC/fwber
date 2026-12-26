// No-warranty notice — full text (Robert's directive, Dec 26, 2026:
// the no-warranty license notice goes on everything pertaining to him).
// The disclaimer below is the standard MIT warranty disclaimer and is
// reproduced verbatim — do not paraphrase, re-case, or re-punctuate it.
// The footer short form (components/SiteFooter.tsx) links here, and both
// strings are pinned character-for-character by
// lib/__tests__/warranty-notice.test.ts.
const WARRANTY_TEXT =
  "THE SOFTWARE IS PROVIDED 'AS IS', WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE."

export default function WarrantyPage() {
  return (
    <div className="container mx-auto py-12 px-4 max-w-4xl">
      <h1 className="text-3xl font-bold bg-clip-text text-transparent bg-gradient-to-r from-purple-400 to-pink-500 mb-6">Warranty Disclaimer</h1>

      <div className="prose dark:prose-invert max-w-none">
        <p>{WARRANTY_TEXT}</p>
      </div>
    </div>
  );
}
