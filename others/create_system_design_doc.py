from pathlib import Path
from PIL import Image, ImageDraw, ImageFont
from docx import Document
from docx.shared import Inches, Pt, RGBColor
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.enum.section import WD_SECTION
from docx.enum.table import WD_TABLE_ALIGNMENT, WD_CELL_VERTICAL_ALIGNMENT
from docx.oxml import OxmlElement
from docx.oxml.ns import qn

ROOT = Path(__file__).resolve().parent
OUT = ROOT / "output"
OUT.mkdir(exist_ok=True)
ARCH = OUT / "kbk_system_architecture.png"
METHOD = OUT / "kbk_prototyping_cycle.png"
DOCX = OUT / "KBK_System_Design_and_Methodology.docx"

NAVY = "#17365D"
BLUE = "#DCEAF7"
LIGHT = "#F4F7FA"
GRAY = "#D9E2F3"
INK = "#1F2937"

def font(size, bold=False):
    choices = ["C:/Windows/Fonts/arialbd.ttf"] if bold else ["C:/Windows/Fonts/arial.ttf"]
    for f in choices:
        if Path(f).exists(): return ImageFont.truetype(f, size)
    return ImageFont.load_default()

def rounded(draw, box, text, fill=BLUE, outline=NAVY, size=22, bold=False):
    draw.rounded_rectangle(box, radius=20, fill=fill, outline=outline, width=2)
    f = font(size, bold)
    words = text.split("\n")
    heights = [draw.textbbox((0,0), w, font=f)[3] for w in words]
    y = (box[1]+box[3]-sum(heights)-8*(len(words)-1))/2
    for w,h in zip(words, heights):
        width = draw.textbbox((0,0), w, font=f)[2]
        draw.text(((box[0]+box[2]-width)/2,y),w,fill=INK,font=f)
        y += h+8

def arrow(draw, start, end, label=None):
    draw.line([start,end], fill=NAVY, width=3)
    x,y=end; dx=x-start[0]; dy=y-start[1]
    if abs(dx) >= abs(dy):
        pts=[(x,y),(x-12 if dx>0 else x+12,y-7),(x-12 if dx>0 else x+12,y+7)]
    else:
        pts=[(x,y),(x-7,y-12 if dy>0 else y+12),(x+7,y-12 if dy>0 else y+12)]
    draw.polygon(pts,fill=NAVY)
    if label:
        f=font(16)
        mx=(start[0]+end[0])/2; my=(start[1]+end[1])/2
        w=draw.textbbox((0,0),label,font=f)[2]
        draw.rectangle((mx-w/2-5,my-14,mx+w/2+5,my+12),fill="white")
        draw.text((mx-w/2,my-11),label,fill=NAVY,font=f)

def architecture_diagram():
    img=Image.new("RGB",(1600,900),"white"); d=ImageDraw.Draw(img)
    d.text((55,35),"KBK Community Resource Management System Architecture",fill=NAVY,font=font(34,True))
    rounded(d,(65,165,360,285),"Public visitors\nand LGU representatives",fill=LIGHT,size=22,bold=True)
    rounded(d,(65,520,360,640),"Active KBK\nadministrators",fill=LIGHT,size=22,bold=True)
    rounded(d,(500,140,970,310),"Public website\nInformation, transparency, projects,\ndistributions, donation guidance, forms",size=22,bold=True)
    rounded(d,(500,480,970,650),"Restricted admin portal\nDonations, donors, beneficiaries, projects,\nallocations, distributions, expenses, reports",size=22,bold=True)
    rounded(d,(1110,90,1510,220),"Supabase Auth and\naccess checks",fill=GRAY,size=22,bold=True)
    rounded(d,(1110,300,1510,460),"Supabase PostgreSQL\nShared records and approved\npublic snapshot",fill=GRAY,size=22,bold=True)
    rounded(d,(1110,560,1510,690),"Supabase Storage and\nEdge Functions",fill=GRAY,size=22,bold=True)
    arrow(d,(360,225),(500,225))
    arrow(d,(360,580),(500,580))
    arrow(d,(970,205),(1110,155))
    arrow(d,(970,265),(1110,370))
    arrow(d,(970,540),(1110,155))
    arrow(d,(970,580),(1110,380))
    arrow(d,(970,625),(1110,625))
    d.text((65,790),"Only information selected for public release is returned to the public website. Private donor, beneficiary, receipt, request, and administrative data remain restricted.",fill=INK,font=font(18))
    img.save(ARCH)

def methodology_diagram():
    img=Image.new("RGB",(1600,540),"white"); d=ImageDraw.Draw(img)
    d.text((55,35),"Prototyping Development Cycle",fill=NAVY,font=font(34,True))
    steps=[("1. Requirements\nIdentification",(60,185,280,340)),("2. Initial\nPrototype",(330,185,550,340)),("3. Review and\nEvaluation",(600,185,820,340)),("4. Development\nand Refinement",(870,185,1090,340)),("5. Testing and\nEvaluation",(1140,185,1360,340)),("6. Final Revision\nand Documentation",(680,390,1030,510))]
    for label,b in steps: rounded(d,b,label,fill=BLUE,size=19,bold=True)
    for a,b in zip(steps[:5],steps[1:6]): arrow(d,(a[1][2],262),(b[1][0],262))
    arrow(d,(1250,340),(1030,450),"accepted")
    arrow(d,(680,450),(280,340),"feedback and corrections")
    d.text((55,105),"Each cycle uses observed user workflows and test results to improve the next version of the system.",fill=INK,font=font(19))
    img.save(METHOD)

def set_cell_shading(cell, fill):
    tcPr=cell._tc.get_or_add_tcPr(); shd=OxmlElement('w:shd'); shd.set(qn('w:fill'),fill); tcPr.append(shd)

def set_cell_margin(cell, top=110, start=110, bottom=110, end=110):
    tc=cell._tc; tcPr=tc.get_or_add_tcPr(); tcMar=tcPr.first_child_found_in('w:tcMar')
    if tcMar is None: tcMar=OxmlElement('w:tcMar'); tcPr.append(tcMar)
    for m,v in [('top',top),('start',start),('bottom',bottom),('end',end)]:
        node=tcMar.find(qn('w:'+m))
        if node is None: node=OxmlElement('w:'+m); tcMar.append(node)
        node.set(qn('w:w'),str(v)); node.set(qn('w:type'),'dxa')

def add_heading(doc, text, level=1):
    p=doc.add_paragraph(style=f'Heading {level}')
    p.paragraph_format.space_before=Pt(14 if level==1 else 9)
    p.paragraph_format.space_after=Pt(5)
    r=p.add_run(text); r.font.color.rgb=RGBColor(0,0,0)
    return p

def add_body(doc, text):
    p=doc.add_paragraph(style='Normal'); p.paragraph_format.space_after=Pt(7); p.paragraph_format.line_spacing=1.12
    p.add_run(text); return p

def add_bullet(doc,text):
    p=doc.add_paragraph(style='List Bullet'); p.paragraph_format.space_after=Pt(3); p.add_run(text); return p

def add_table(doc, headers, rows, widths=None):
    t=doc.add_table(rows=1,cols=len(headers)); t.alignment=WD_TABLE_ALIGNMENT.CENTER; t.style='Table Grid'
    for i,h in enumerate(headers):
        c=t.rows[0].cells[i]; c.text=h; set_cell_shading(c,NAVY[1:]); set_cell_margin(c)
        for r in c.paragraphs[0].runs: r.font.bold=True; r.font.color.rgb=RGBColor(255,255,255); r.font.size=Pt(9)
    for row_i,row in enumerate(rows):
        cells=t.add_row().cells
        for i,value in enumerate(row):
            c=cells[i]; c.text=value; c.vertical_alignment=WD_CELL_VERTICAL_ALIGNMENT.CENTER; set_cell_margin(c)
            if row_i%2==1: set_cell_shading(c,'F4F7FA')
            for p in c.paragraphs:
                for r in p.runs: r.font.size=Pt(8.5)
    if widths:
        for row in t.rows:
            for c,w in zip(row.cells,widths): c.width=Inches(w)
    doc.add_paragraph().paragraph_format.space_after=Pt(2)
    return t

def build_doc():
    architecture_diagram(); methodology_diagram()
    doc=Document(); sec=doc.sections[0]
    sec.top_margin=Inches(.7); sec.bottom_margin=Inches(.65); sec.left_margin=Inches(.72); sec.right_margin=Inches(.72)
    styles=doc.styles
    styles['Normal'].font.name='Arial'; styles['Normal']._element.rPr.rFonts.set(qn('w:ascii'),'Arial'); styles['Normal']._element.rPr.rFonts.set(qn('w:hAnsi'),'Arial'); styles['Normal'].font.size=Pt(10.5)
    for name,size in [('Title',18),('Heading 1',14),('Heading 2',11.5)]:
        styles[name].font.name='Arial'; styles[name].font.size=Pt(size); styles[name].font.bold=True; styles[name].font.color.rgb=RGBColor(0,0,0)
    footer=sec.footer.paragraphs[0]; footer.alignment=WD_ALIGN_PARAGRAPH.CENTER; footer.add_run('KBK Community Resource Management System')
    for run in footer.runs: run.font.size=Pt(8); run.font.color.rgb=RGBColor(80,80,80)
    p=doc.add_paragraph(style='Title'); p.alignment=WD_ALIGN_PARAGRAPH.CENTER; p.add_run('System Design and Methodology')
    p=doc.add_paragraph(); p.alignment=WD_ALIGN_PARAGRAPH.CENTER; r=p.add_run('KBK Community Resource Management System'); r.bold=True; r.font.size=Pt(11)
    add_body(doc,'This section describes the development method and high-level design of the KBK Community Resource Management System. The system centralizes donation tracking, project monitoring, assistance-related records, and approved public transparency information while protecting restricted administrative data.')
    add_heading(doc,'Development Methodology Prototyping Model',1)
    add_body(doc,'The project uses the Prototyping Model. This method is suitable because the system contains connected public and administrative modules whose forms, access rules, data relationships, and reports need to be reviewed with users before the final implementation is accepted. A working version can be shown early, evaluated against KBK workflows, and revised in short cycles.')
    add_body(doc,'The process begins by identifying the information that KBK needs to manage and the information that may be published. The team prepares a usable interface, connects the required backend services, tests complete record flows, and then improves the design using feedback and observed issues. The cycle continues until the modules satisfy the agreed requirements.')
    doc.add_picture(str(METHOD),width=Inches(6.85)); doc.paragraphs[-1].alignment=WD_ALIGN_PARAGRAPH.CENTER
    cap=doc.add_paragraph(); cap.alignment=WD_ALIGN_PARAGRAPH.CENTER; rr=cap.add_run('Figure 1. Prototyping development cycle'); rr.italic=True; rr.font.size=Pt(9)
    add_heading(doc,'Prototyping Phases',2)
    phases=[
      ('Phase 1 Requirements Identification','Identify the records, user roles, public information, and business rules required for donation tracking, donor and beneficiary management, projects, allocations, distributions, expenses, assistance requests, and reporting.'),
      ('Phase 2 Initial Prototype Development','Prepare the public website and administrator interfaces, including navigation, forms, dashboards, tables, public transparency pages, and selected report views.'),
      ('Phase 3 Prototype Evaluation','Review the screens and record flows with intended users. Confirm that fields, statuses, access restrictions, calculations, and public/private boundaries match the KBK workflow.'),
      ('Phase 4 System Development and Refinement','Implement and refine HTML, CSS, JavaScript, Supabase Authentication, PostgreSQL tables, Row Level Security policies, Storage, and Edge Functions. Correct issues found during review.'),
      ('Phase 5 Testing and Evaluation','Test administrator login, creation and update of records, donor-to-donation links, project allocations, distribution histories, private receipt access, public snapshots, protected form submission, and report generation.'),
      ('Phase 6 Final Revision and Documentation','Resolve verified defects, document the final functions and access rules, recheck public privacy controls, and prepare the system for demonstration and user evaluation.')]
    for title,desc in phases:
        p=doc.add_paragraph(); p.paragraph_format.space_before=Pt(4); r=p.add_run(title); r.bold=True; p.add_run('. '+desc)
    add_heading(doc,'System Design',1)
    add_body(doc,'The design follows a web-based client and backend-service architecture. The public website and the restricted administrator portal share a consistent interface layer, while Supabase services provide controlled authentication, centralized data storage, protected file storage, and server-side submission processing. The public website receives only an approved and filtered view of organizational information.')
    doc.add_picture(str(ARCH),width=Inches(6.85)); doc.paragraphs[-1].alignment=WD_ALIGN_PARAGRAPH.CENTER
    cap=doc.add_paragraph(); cap.alignment=WD_ALIGN_PARAGRAPH.CENTER; rr=cap.add_run('Figure 2. High-level system architecture'); rr.italic=True; rr.font.size=Pt(9)
    add_heading(doc,'System Components and Responsibilities',2)
    add_table(doc,['Component','Primary responsibility','Key integration'],[
      ('Public website','Presents KBK information, donation guidance, approved transparency data, projects, distributions, and public forms.','Reads the filtered public snapshot; sends protected request and feedback submissions.'),
      ('Administrator portal','Allows active KBK administrators to manage operational records and review summaries.','Uses authenticated access to create, read, update, and delete permitted records.'),
      ('Authentication and access control','Confirms an administrator session and restricts data access according to active-admin and RLS rules.','Supabase Auth, application checks, and database Row Level Security.'),
      ('Central database','Stores linked donation, donor, beneficiary, project, allocation, distribution, expense, inventory, request, and report data.','Supabase PostgreSQL serves shared records and approved public aggregates.'),
      ('Private files and server operations','Stores receipt/supporting files and validates public form submissions without exposing privileged keys.','Supabase Storage and Edge Functions; Turnstile protects public forms.')
    ],[1.25,2.85,2.75])
    add_heading(doc,'Data Relationships and Privacy Controls',2)
    add_bullet(doc,'A donation may be linked to a donor and a project. Cash donations may also have allocation records that identify the intended project or purpose.')
    add_bullet(doc,'Projects can be associated with allocations, distributions, expenses, inventory needs, and public progress information.')
    add_bullet(doc,'Distributions may be linked to beneficiary and project records to preserve assistance history and support monitoring.')
    add_bullet(doc,'Receipts and supporting documents are stored as private files for authorized administrative use; they are not included in public transparency pages.')
    add_bullet(doc,'Public pages use approved information only. Donor contact details, beneficiary personal information, assistance requests, internal notes, and private files are excluded from the public view.')
    add_heading(doc,'Proposed System Workflow',1)
    steps=[
      'A visitor opens the public website to view KBK information, donation guidance, public projects, approved transparency summaries, and distribution updates.',
      'A visitor who submits a contact message or LGU assistance request completes the public form and passes the Turnstile check. The request is validated by the Edge Function and saved to the private inbox.',
      'An active KBK administrator signs in through Supabase Authentication. The system confirms the session and active administrator profile before opening restricted pages.',
      'The administrator records or updates donations, donors, beneficiaries, projects, inventory, allocations, distributions, expenses, and relevant statuses.',
      'The system stores linked records in PostgreSQL and stores receipt files in private Storage. Database policies restrict access to permitted users.',
      'The administrator reviews dashboard values and generates reports from saved records. Only approved summaries are made available through the public transparency view.',
      'The administrator signs out after completing the required tasks.' ]
    for i,s in enumerate(steps,1):
        p=doc.add_paragraph(style='List Number'); p.paragraph_format.space_after=Pt(3); p.add_run(s)
    add_heading(doc,'Testing and Acceptance Criteria',2)
    add_table(doc,['Area','Acceptance check'],[
      ('Access control','Unauthenticated users cannot access administrative modules; active administrators can access only permitted data.'),
      ('Record management','Creation, update, deletion, validation, and relationships between donations, projects, donors, beneficiaries, and distributions work as expected.'),
      ('Public transparency','Public pages show approved aggregate information only and do not reveal restricted records or private files.'),
      ('Protected submissions','Public request and feedback forms validate required entries, use Turnstile, and save successful submissions to the private inbox.'),
      ('Reporting and storage','Reports reflect saved records; private receipts open through authorized access and remain unavailable to public users.')
    ],[1.55,5.3])
    doc.save(DOCX)

if __name__ == '__main__': build_doc(); print(DOCX)
